// Image variants on an fffleet fleet (job type `image`, built-in executor of fffleet-executors).
//
// The fleet reads the original from a public https URL (sissi's own /media route) and returns each
// variant inline (base64). Variant names, sizes and storage keys stay here; the fleet only resizes.
// Nothing in this module loads sharp: a lean sissi image can run with WORK_BACKEND=fleet.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createFleet } from 'fffleet';
import { inferContentType } from '../storage/common.mjs';

export const FLEET_IMAGE_TIMEOUT_MS = 120_000;
export const FLEET_STANDARD_WIDTHS = Object.freeze([480, 720, 1080, 1440]);
const WEBP_QUALITY = 82;
const FORMAT_FOR_EXT = Object.freeze({ webp: 'webp', png: 'png', jpg: 'jpeg', jpeg: 'jpeg' });

/** The fleet client (zero-dependency `fffleet`). No local fallback: the caller decides what a failure means. */
export function createImageFleet({ url, token = null, fetch: doFetch, requestTimeoutMs } = {}) {
  return createFleet({ url, token: token ?? undefined, fallback: 'none', fetch: doFetch, requestTimeoutMs });
}

/**
 * The job spec. The id is derived from the source and the operations, so a retry returns the same job
 * (or its result) instead of starting it twice.
 */
export function imageJobSpec({ sha256, inputUrl, operations, analysis = [] }) {
  const sig = crypto.createHash('sha256').update(JSON.stringify({ operations, analysis })).digest('hex').slice(0, 16);
  return {
    contract: 1,
    id: `img-${String(sha256).slice(0, 40)}-${sig}`,
    kind: 'batch',
    type: 'image',
    inputs: [{ name: 'source', uri: inputUrl }],
    image: { operations, analysis },
  };
}

/** Submits the job and waits for it. Rejects on failure or timeout; a timed-out job is cancelled. */
export async function runImageJob({ fleet, spec, timeoutMs = FLEET_IMAGE_TIMEOUT_MS }) {
  const job = await fleet.submit(spec);
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('fleet image job timed out')), timeoutMs);
  });
  try {
    const snap = await Promise.race([job.done, timeout]);
    if (snap?.state !== 'succeeded') {
      throw new Error(`fleet image job ${snap?.error?.code ?? snap?.state ?? 'unknown'}`);
    }
    return snap;
  } catch (err) {
    if (typeof job.cancel === 'function') job.cancel().catch(() => {});
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function inlineBuffer(snap, name) {
  const out = (snap.outputs ?? []).find((o) => o.name === name);
  if (!out || typeof out.base64 !== 'string') throw new Error(`fleet image job returned no inline "${name}"`);
  return { buf: Buffer.from(out.base64, 'base64'), out };
}

async function putBuffer(storage, mediaId, ext, buf, contentType) {
  const tmpPath = path.join(os.tmpdir(), `sissi-fleet-${crypto.randomBytes(8).toString('hex')}.${ext}`);
  await fs.writeFile(tmpPath, buf);
  try {
    await storage.putMediaFromFile(mediaId, ext, tmpPath, contentType);
  } finally {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
  }
}

/**
 * The standard WebP ladder for an uploaded image, same result shape as the local generateVariants.
 * Every size is requested without enlargement; only sizes below the original's width are stored.
 */
export async function generateVariantsOnFleet({ fleet, sha256, inputUrl, storage, widths = FLEET_STANDARD_WIDTHS, timeoutMs }) {
  const operations = widths.map((w) => ({
    name: `w${w}`,
    resize: { width: w, fit: 'inside', withoutEnlargement: true },
    format: 'webp',
    quality: WEBP_QUALITY,
  }));
  const snap = await runImageJob({ fleet, spec: imageJobSpec({ sha256, inputUrl, operations, analysis: ['metadata'] }), timeoutMs });
  const meta = (snap.outputs ?? []).find((o) => o.name === 'analysis')?.data?.metadata;
  const origWidth = meta?.width;
  const origHeight = meta?.height;
  if (!origWidth || !origHeight) return { width: null, height: null, variants: [] };

  const variants = [];
  for (const w of widths) {
    if (w >= origWidth) continue;
    const { buf, out } = inlineBuffer(snap, `w${w}`);
    const mediaId = `${sha256}-${w}w`;
    await putBuffer(storage, mediaId, 'webp', buf, 'image/webp');
    variants.push({ width: out.width || w, height: out.height, ext: 'webp', mediaId });
  }
  return { width: origWidth, height: origHeight, variants };
}

/**
 * One variant on demand, same result shape as the local getOrGenerateVariant. Returns null for a tag or
 * extension the fleet path does not serve (the caller then decides what to do).
 */
export async function getVariantOnFleet({ fleet, sha256, inputUrl, storage, variantTag, ext, timeoutMs }) {
  const width = parseInt(variantTag, 10);
  const format = FORMAT_FOR_EXT[ext];
  if (!format || !Number.isFinite(width) || width <= 0 || width > 4000) return null;
  const operations = [{ name: 'v', resize: { width, fit: 'inside', withoutEnlargement: true }, format, quality: WEBP_QUALITY }];
  const snap = await runImageJob({ fleet, spec: imageJobSpec({ sha256, inputUrl, operations }), timeoutMs });
  const { buf } = inlineBuffer(snap, 'v');
  const contentType = inferContentType(ext);
  await putBuffer(storage, `${sha256}-${variantTag}`, ext, buf, contentType);
  return { stream: Readable.from(buf), size: buf.length, contentType, start: 0, end: buf.length - 1 };
}
