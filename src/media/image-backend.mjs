// Where image variants are made: locally with sharp (default) or on an fffleet fleet (WORK_BACKEND=fleet).
//
// Additive and toggled: the local code stays and is the default. With `fleet`, a fleet failure falls back to
// the local path when sharp is available (uploads and on-demand variants alike); without sharp the caller gets
// no variants and the original is still served. The fleet needs a public https URL of the original, which is
// sissi's own /media route, so an image is only sent to the fleet once it is stored.
import { generateVariants, getOrGenerateVariant, findOriginalExt } from './variants.mjs';
import { createImageFleet, generateVariantsOnFleet, getVariantOnFleet } from './fleet-image.mjs';

export const WORK_BACKENDS = Object.freeze(['local', 'fleet']);

/** Reads WORK_BACKEND (default local) and the fleet URL/token (FFFLEET_URL, FFFLEET_TOKEN, shared with flash checks). */
export function imageBackendFromEnv(env = process.env) {
  const raw = String(env.WORK_BACKEND ?? '').trim().toLowerCase();
  const mode = raw === '' ? 'local' : raw;
  if (!WORK_BACKENDS.includes(mode)) {
    throw new Error(`WORK_BACKEND must be "local" or "fleet" (got "${env.WORK_BACKEND}")`);
  }
  const fleetUrl = String(env.FFFLEET_URL ?? '').trim().replace(/\/+$/, '') || null;
  const fleetToken = String(env.FFFLEET_TOKEN ?? '').trim() || null;
  return { mode, fleetUrl, fleetToken };
}

/**
 * Start-up check. Fails loudly when the chosen backend cannot work: `fleet` without a URL, or `local`
 * without sharp (a lean image built with LOCAL_PROCESSING=false).
 */
export async function assertImageBackendReady(cfg, { importSharp = () => import('sharp') } = {}) {
  if (cfg.mode === 'fleet') {
    if (!cfg.fleetUrl) throw new Error('WORK_BACKEND=fleet needs FFFLEET_URL');
    return;
  }
  try {
    await importSharp();
  } catch (err) {
    throw new Error(
      `WORK_BACKEND=local but sharp cannot be loaded (${err?.code ?? err?.message}). ` +
        'Build the image with LOCAL_PROCESSING=true, or set WORK_BACKEND=fleet with FFFLEET_URL.',
    );
  }
}

const isFleetReadable = url => typeof url === 'string' && /^https:\/\//.test(url);

/**
 * The backend object. `fetch` is injectable for tests. `publicBaseUrl` is the public sissi base (with the
 * public path), used to build the URL the fleet reads the original from.
 */
export function createImageBackend(cfg = { mode: 'local' }, { fetch: doFetch, publicBaseUrl = null } = {}) {
  const fleet = cfg.mode === 'fleet' ? createImageFleet({ url: cfg.fleetUrl, token: cfg.fleetToken, fetch: doFetch }) : null;
  const mediaUrl = (sha256, ext) => (publicBaseUrl ? `${publicBaseUrl.replace(/\/+$/, '')}/media/${sha256}.${ext}` : null);

  return {
    mode: cfg.mode,

    /**
     * Variants for an image that is already stored. `input` is a Buffer or file path for the local path.
     * @param {{ storage: object, sha256: string, ext: string, input: Buffer | string }} opts
     */
    async variantsForUpload({ storage, sha256, ext, input }) {
      const url = mediaUrl(sha256, ext);
      if (fleet && isFleetReadable(url)) {
        try {
          return await generateVariantsOnFleet({ fleet, sha256, inputUrl: url, storage });
        } catch {
          // fall through to the local path
        }
      }
      return generateVariants(input, sha256, storage);
    },

    /** On-demand variant. Tries the fleet first when configured, then the local path. */
    async variant({ storage, sha256, variantTag, ext }) {
      if (fleet) {
        const origExt = await findOriginalExt(storage, sha256);
        const url = origExt ? mediaUrl(sha256, origExt) : null;
        if (isFleetReadable(url)) {
          try {
            const found = await getVariantOnFleet({ fleet, sha256, inputUrl: url, storage, variantTag, ext });
            if (found) return found;
          } catch {
            // fall through to the local path
          }
        }
      }
      return getOrGenerateVariant(storage, sha256, variantTag, ext);
    },
  };
}

const backends = new WeakMap();

/** One backend per config object (the config is built once at start-up). */
export function getImageBackend(config) {
  const cfg = config?.imageBackend ?? { mode: 'local' };
  if (!backends.has(config ?? cfg)) {
    const publicBaseUrl = config?.baseUrl ? `${config.baseUrl}${config.publicPath ?? ''}` : null;
    backends.set(config ?? cfg, createImageBackend(cfg, { publicBaseUrl }));
  }
  return backends.get(config ?? cfg);
}
