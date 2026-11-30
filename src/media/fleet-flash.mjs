// Flash check on an fffleet fleet (built-in job type `flash-analysis`, inline JSON report).
//
// The fleet reports facts: counts, intervals and generalFlashes.exceedsThreePerSecond. The verdict and
// the warn-only policy live here. Video is never refused: a fleet problem returns `unavailable` and the
// caller falls back to the local check or marks the video unchecked.
//
// The WCAG rule is an approximation and has not been validated against a reference clip set.

export const FLASH_STANDARD = 'wcag-2.3.1';
export const FLASH_REPORT_MAX_BYTES = 1024 * 1024;
import { analyseFlashes } from './flash.mjs';

const POLL_MS = 1000;
const FINAL = new Set(['succeeded', 'failed', 'cancelled']);

/** A content-derived job id: the same video always maps to the same job, so retries return it. */
export function flashJobId(sha256) {
  return `flash-${String(sha256).slice(0, 40)}`;
}

/**
 * The job spec. `inputUrl` must be a presigned https GET or an s3:// URI the fleet can read.
 * `redact` keeps a token in the URL out of job events and logs.
 */
export function buildFlashJobSpec({ sha256, inputUrl, redact = [] }) {
  return {
    contract: 1,
    id: flashJobId(sha256),
    kind: 'batch',
    type: 'flash-analysis',
    inputs: [{ name: 'video', uri: inputUrl }],
    outputs: [{ name: 'report', uri: 'inline:', contentType: 'application/json', maxBytes: FLASH_REPORT_MAX_BYTES }],
    'flash-analysis': { standard: FLASH_STANDARD, sampleFps: 25, width: 64 },
    redact: redact.filter((r) => typeof r === 'string' && r.length >= 4 && r.length <= 512),
  };
}

/** Maps a fleet report to the verdict the rest of the server uses (same shape as the local check). */
export function verdictFromReport(report) {
  const general = report?.generalFlashes;
  if (!general || typeof general.exceedsThreePerSecond !== 'boolean') {
    return { status: 'unavailable', reason: 'the fleet report has no flash summary' };
  }
  return {
    status: general.exceedsThreePerSecond ? 'flashing' : 'passed',
    maxPerSecond: Number(general.maxInAnyOneSecond) || 0,
    source: 'fleet',
  };
}

/**
 * Submits the job and waits for its final state. Never throws: every failure is `unavailable`.
 * @param {{ url: string, token?: string, sha256: string, inputUrl: string, redact?: string[],
 *           fetch?: typeof fetch, pollMs?: number, timeoutMs?: number }} opts
 */
export async function analyseFlashesOnFleet(opts) {
  const { url, token, sha256, inputUrl, redact = [], fetch: doFetch = globalThis.fetch, pollMs = POLL_MS, timeoutMs = 10 * 60 * 1000 } = opts;
  if (!url || !inputUrl) return { status: 'unavailable', reason: 'fleet or input not configured' };
  const base = url.replace(/\/+$/, '');
  const headers = { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const spec = buildFlashJobSpec({ sha256, inputUrl, redact });
  try {
    const sub = await doFetch(`${base}/v1/jobs`, { method: 'POST', headers, body: JSON.stringify(spec) });
    if (![200, 201, 202, 409].includes(sub.status)) {
      return { status: 'unavailable', reason: `fleet refused the job (${sub.status})` };
    }
    if (sub.status === 409) {
      // A different spec already owns this id; treat as unavailable rather than reading someone else's result.
      return { status: 'unavailable', reason: 'job id conflict' };
    }
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const res = await doFetch(`${base}/v1/jobs/${encodeURIComponent(spec.id)}`, { headers });
      if (!res.ok) return { status: 'unavailable', reason: `fleet status ${res.status}` };
      const job = await res.json();
      if (FINAL.has(job.state)) {
        if (job.state !== 'succeeded') {
          return { status: 'unavailable', reason: job.error?.code ? `fleet job ${job.error.code}` : `fleet job ${job.state}` };
        }
        const out = (job.outputs ?? []).find((o) => o.name === 'report');
        if (!out || out.data === undefined) return { status: 'unavailable', reason: 'fleet returned no report' };
        return verdictFromReport(out.data);
      }
      if (Date.now() > deadline) return { status: 'unavailable', reason: 'fleet job timed out' };
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  } catch (err) {
    return { status: 'unavailable', reason: `fleet unreachable: ${err?.message ?? err}` };
  }
}

/** Reads the fleet settings from the environment. Both must be set for the fleet to be used. */
export function fleetFlashFromEnv(env = process.env) {
  const url = (env.FFFLEET_URL ?? '').trim();
  return url ? { url, token: (env.FFFLEET_TOKEN ?? '').trim() || null } : null;
}

/**
 * The check used by uploads and pushes. With a fleet and a URL the fleet can read it runs there; any
 * fleet problem falls back to the local ffmpeg check (which may itself say unchecked). Never throws.
 * @param {{ fleet?: {url: string, token?: string} | null, sha256: string, tmpPath: string, inputUrl?: string, redact?: string[] }} opts
 */
export async function checkVideoFlashes({ fleet, sha256, tmpPath, inputUrl, redact = [], fetch: doFetch } = {}) {
  if (fleet?.url && inputUrl && /^https:\/\//.test(inputUrl)) {
    const result = await analyseFlashesOnFleet({ url: fleet.url, token: fleet.token, sha256, inputUrl, redact, fetch: doFetch, pollMs: 1 });
    if (result.status !== 'unavailable') return result;
  }
  return analyseFlashes(tmpPath);
}
