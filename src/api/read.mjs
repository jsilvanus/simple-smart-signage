import { pipeline } from 'node:stream/promises';
import { HttpError, sendJson } from '../router.mjs';
import { hasRight, rightsForTarget } from '../auth/tunnus.mjs';
import { getImageBackend } from '../media/image-backend.mjs';
import { sanitisePrintId } from '../views/embed.mjs';

const SCREEN_ID_RE = /^[a-z0-9-]{1,40}$/;
const MEDIA_FILE_RE = /^([0-9a-f]{64})(?:-(\d+w))?\.([a-z0-9]+)$/;
const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable';

function toHttpError(err) {
  if (err instanceof HttpError) return err;
  if (err && err.name === 'StateError') {
    return new HttpError(err.code, err.message, err.status);
  }
  return err;
}

function isRangeUnsatisfiableError(err) {
  if (!err) return false;
  if (err instanceof RangeError) return true;
  if (err.name === 'InvalidRange' || err.Code === 'InvalidRange' || err.code === 'InvalidRange') return true;
  if (err.$metadata?.httpStatusCode === 416) return true;
  return false;
}

/**
 * Parses a single HTTP `Range: bytes=...` header against total `size`.
 * Returns `{ start, end }` (inclusive) or `null` when the range is invalid/unsatisfiable.
 */
function parseByteRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!m) return null;

  const [, rawStart, rawEnd] = m;
  if (rawStart === '' && rawEnd === '') return null;
  if (size <= 0) return null;

  if (rawStart === '') {
    // Suffix range: bytes=-N
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    const start = Math.max(0, size - suffix);
    return { start, end: size - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0 || start >= size) return null;

  if (rawEnd === '') {
    // Open-ended range: bytes=N-
    return { start, end: size - 1 };
  }

  const end = Number(rawEnd);
  if (!Number.isSafeInteger(end) || end < start) return null;

  return { start, end: Math.min(end, size - 1) };
}

function sendRangeNotSatisfiable(res, size) {
  res.writeHead(416, {
    'content-range': `bytes */${size}`,
    'content-length': 0,
  });
  res.end();
}

async function resolveMissingExts(storage, entries) {
  if (!entries.some((e) => !e.ext)) return null;
  const bySha = new Map();
  for await (const obj of storage.listMedia()) {
    if (!bySha.has(obj.sha256)) {
      bySha.set(obj.sha256, obj.ext);
    }
  }
  return bySha;
}

function targetOf(s) {
  return { kind: (s.kind ?? 'screen') === 'screen' ? 'screen' : 'view', id: s.id };
}

function formatScreen(s, principal) {
  const rights = principal?.kind === 'tunnus' ? rightsForTarget(principal, targetOf(s)) : undefined;
  return {
    id: s.id,
    kind: s.kind ?? 'screen',
    name: s.name,
    orientation: s.orientation,
    width: s.width ?? null,
    height: s.height ?? null,
    defaultImageSeconds: s.defaultImageSeconds,
    maxVideoSeconds: s.maxVideoSeconds ?? null,
    entryCount: s.entryCount,
    enabledEntryCount: s.enabledEntryCount,
    playlistVersion: s.playlistVersion,
    ...(s.kind === 'view' || s.kind === 'aggregate' ? { embed: s.embed ?? null } : {}),
    ...(rights ? { rights } : {}),
  };
}

async function streamMedia(req, res, status, headers, stream) {
  res.writeHead(status, headers);
  if (req.method === 'HEAD') {
    stream.destroy();
    res.end();
    return;
  }

  res.once('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  try {
    await pipeline(stream, res);
  } catch (err) {
    if (!res.destroyed && !res.writableEnded) {
      res.destroy(err);
    }
  }
}

function formatUseAt(startDatetime, endDatetime) {
  if (!startDatetime && !endDatetime) return null;
  const start = startDatetime ? String(startDatetime).slice(0, 10) : '';
  const end = endDatetime ? String(endDatetime).slice(0, 10) : '';
  return `${start}/${end}`;
}

/**
 * Registers Step 1 read-only endpoints:
 * - `GET /api/v1/screens` (authenticated)
 * - `GET /api/v1/screens/:screenId` (authenticated)
 * - `GET /s/:screenId/playlist.json` (public)
 * - `GET /media/:file` (public, Range-capable)
 */
export function registerReadRoutes(router, ctx) {
  const { auth, state, storage } = ctx;

  router.get('/api/v1/screens', async (req, res) => {
    auth.applyCors(req, res);
    const principal = await auth.authenticate(req);
    auth.assertRights?.(principal, 'read');
    const kind = new URL(req.url, 'http://x').searchParams.get('kind');
    if (kind !== null && !['screen', 'view', 'aggregate'].includes(kind)) {
      throw new HttpError('INVALID_KIND', 'kind must be screen, view or aggregate', 422);
    }
    let list = await state.listScreens();
    if (principal?.kind === 'tunnus') {
      list = list.filter((s) => hasRight(principal, 'read', targetOf(s)));
    }
    if (kind) list = list.filter((s) => (s.kind ?? 'screen') === kind);
    sendJson(res, 200, { screens: list.map((s) => formatScreen(s, principal)) });
  });

  router.get('/api/v1/screens/:screenId', async (req, res, { params }) => {
    auth.applyCors(req, res);
    const principal = await auth.authenticate(req);

    const { screenId } = params;
    if (!SCREEN_ID_RE.test(screenId)) {
      throw new HttpError('SCREEN_NOT_FOUND', `Unknown screen: ${screenId}`, 404);
    }

    let screen;
    try {
      screen = await state.getScreen(screenId);
    } catch (err) {
      throw toHttpError(err);
    }

    auth.assertRights?.(principal, 'read', targetOf(screen));

    const fallbackExts = await resolveMissingExts(storage, screen.entries);
    const entries = screen.entries.map((e, order) => {
      const ext = e.ext || fallbackExts?.get(e.mediaId) || 'bin';
      const thumbnailUrl =
        e.kind === 'video'
          ? e.thumbMediaId
            ? router.url(`/media/${e.thumbMediaId}.${e.thumbExt || 'png'}`)
            : null
          : router.url(`/media/${e.mediaId}-480w.webp`);

      return {
        entryId: e.entryId,
        order,
        title: e.title ?? null,
        kind: e.kind,
        enabled: e.enabled !== false,
        seconds: e.seconds,
        width: e.width ?? null,
        height: e.height ?? null,
        mediaId: e.mediaId,
        ext,
        assetUrl: router.url(`/media/${e.mediaId}.${ext}`),
        thumbnailUrl,
        variants: (e.variants ?? []).map((v) => ({
          width: v.width,
          height: v.height,
          ext: v.ext,
          url: router.url(`/media/${e.mediaId}-${v.width}w.${v.ext}`),
        })),
        canvaDesignId: e.canvaDesignId ?? null,
        pushId: e.pushId ?? null,
        addedAt: e.addedAt ?? null,
        startDatetime: e.startDatetime ?? null,
        endDatetime: e.endDatetime ?? null,
        useAt: formatUseAt(e.startDatetime, e.endDatetime),
        alt: e.alt ?? null,
        headline: e.headline ?? null,
        caption: e.caption ?? null,
        link: e.link ?? null,
        printId: sanitisePrintId(e.printId),
      };
    });

    sendJson(res, 200, {
      screen: formatScreen(screen, principal),
      entries,
    });
  });

  router.get('/s/:screenId/playlist.json', async (req, res, { params }) => {
    const { screenId } = params;
    if (!SCREEN_ID_RE.test(screenId)) {
      throw new HttpError('SCREEN_NOT_FOUND', `Unknown screen: ${screenId}`);
    }

    let playlist;
    try {
      playlist = await state.getPlaylist(screenId);
    } catch (err) {
      throw toHttpError(err);
    }

    const fallbackExts = await resolveMissingExts(storage, playlist.entries);
    const entries = playlist.entries.map((e) => {
      const ext = e.ext || fallbackExts?.get(e.mediaId) || 'bin';
      return {
        entryId: e.entryId,
        kind: e.kind,
        url: router.url(`/media/${e.mediaId}.${ext}`),
        sha256: e.mediaId,
        seconds: e.seconds,
        background: e.background ?? null,
        playbackRate: e.playbackRate ?? 1.0,
        clipStart: e.clipStart ?? null,
        clipEnd: e.clipEnd ?? null,
        playCount: e.playCount ?? (e.playForSeconds ? null : 1),
        playForSeconds: e.playForSeconds ?? null,
      };
    });

    sendJson(
      res,
      200,
      {
        screenId: playlist.screenId,
        version: playlist.version,
        // ISO time of the next entry going live or expiring (null when nothing is scheduled). Players re-sync then.
        nextChangeAt: playlist.nextChangeAt,
        orientation: playlist.orientation,
        background: playlist.background ?? '#000000',
        // Server clock (ms). Players use it to find the shared position in the cycle (see docs/playback-sync.md).
        serverTime: Date.now(),
        entries,
      },
      { 'cache-control': 'no-cache', 'access-control-allow-origin': '*' },
    );
  });

  router.get('/media/:file', async (req, res, { params }) => {
    const match = MEDIA_FILE_RE.exec(params.file);
    if (!match) {
      throw new HttpError('NOT_FOUND', 'Not found');
    }
    const [, sha256, variantTag, ext] = match;
    const mediaId = variantTag ? `${sha256}-${variantTag}` : sha256;
    const rangeHeader = req.headers.range;

    if (!rangeHeader) {
      let media = await storage.getMedia(mediaId, ext);
      if (!media && variantTag) {
        media = await getImageBackend(ctx.config).variant({ storage, sha256, variantTag, ext });
      }
      if (!media) {
        throw new HttpError('NOT_FOUND', 'Not found');
      }

      await streamMedia(
        req,
        res,
        200,
        {
          'accept-ranges': 'bytes',
          'content-type': media.contentType,
          'content-length': media.size,
          'cache-control': CACHE_IMMUTABLE,
          'access-control-allow-origin': '*',
        },
        media.stream,
      );
      return;
    }

    let stat = await storage.statMedia(mediaId, ext);
    if (!stat && variantTag) {
      const generated = await getImageBackend(ctx.config).variant({ storage, sha256, variantTag, ext });
      if (generated) {
        stat = await storage.statMedia(mediaId, ext);
      }
    }
    if (!stat) {
      throw new HttpError('NOT_FOUND', 'Not found');
    }

    const parsed = parseByteRange(rangeHeader, stat.size);
    if (!parsed) {
      sendRangeNotSatisfiable(res, stat.size);
      return;
    }

    let media;
    try {
      media = await storage.getMedia(mediaId, ext, parsed);
    } catch (err) {
      if (isRangeUnsatisfiableError(err)) {
        sendRangeNotSatisfiable(res, stat.size);
        return;
      }
      throw err;
    }

    if (!media) {
      throw new HttpError('NOT_FOUND', 'Not found');
    }

    const chunkLen = media.end - media.start + 1;
    await streamMedia(
      req,
      res,
      206,
      {
        'accept-ranges': 'bytes',
        'content-type': media.contentType,
        'content-length': chunkLen,
        'content-range': `bytes ${media.start}-${media.end}/${media.size}`,
        'cache-control': CACHE_IMMUTABLE,
        'access-control-allow-origin': '*',
      },
      media.stream,
    );
  });
}
