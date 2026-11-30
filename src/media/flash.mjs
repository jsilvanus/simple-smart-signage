// Flash analysis for uploaded video (WCAG 2.3.1, "no more than three flashes in any one second").
// An approximation, NOT the Harding test: it looks at the average brightness of a small grey copy of
// each frame, so it finds whole-screen flashes but misses small or red-only flashes. A "flash" here is
// an up-and-down (or down-and-up) change of at least 10% relative luminance whose darker level is below 0.8.
// The uploader is still asked to confirm (admin), so this is a second safeguard, not a certificate.
import { spawn } from 'node:child_process';

export const FLASH_THRESHOLD = 0.1;
export const FLASH_MAX_PER_SECOND = 3;
const FRAME_W = 64;
const FRAME_H = 36;
const ANALYSE_FPS = 30;
const MAX_SECONDS = 600;
const TIMEOUT_MS = 60000;

/** WCAG relative-luminance channel transfer for one 0..1 value. */
function linear(v) {
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** Mean relative luminance of each frame, from raw 8-bit grey pixels (frameSize bytes per frame). */
export function frameLuminances(grey, frameSize) {
  const out = [];
  for (let off = 0; off + frameSize <= grey.length; off += frameSize) {
    let sum = 0;
    for (let i = 0; i < frameSize; i++) sum += linear(grey[off + i] / 255);
    out.push(sum / frameSize);
  }
  return out;
}

/** Turning points of a luminance series; a swing counts only once it is at least `threshold` high. */
export function turningPoints(lums, threshold = FLASH_THRESHOLD) {
  if (lums.length === 0) return [];
  const tps = [{ i: 0, v: lums[0] }];
  let extI = 0;
  let extV = lums[0];
  let dir = 0;
  for (let i = 1; i < lums.length; i++) {
    const v = lums[i];
    if (dir >= 0 && v >= extV) {
      extI = i;
      extV = v;
      dir = 1;
    } else if (dir <= 0 && v <= extV) {
      extI = i;
      extV = v;
      dir = -1;
    } else if (Math.abs(v - extV) >= threshold) {
      tps.push({ i: extI, v: extV });
      extI = i;
      extV = v;
      dir = -dir || -1;
    }
  }
  tps.push({ i: extI, v: extV });
  return tps;
}

/** Times (in frames) of flashes: an interior turning point where both swings are big and the darker level is below 0.8. */
export function flashFrames(lums, threshold = FLASH_THRESHOLD) {
  const tps = turningPoints(lums, threshold);
  const hits = [];
  for (let k = 1; k < tps.length - 1; k++) {
    const a = tps[k - 1];
    const b = tps[k];
    const c = tps[k + 1];
    const swing1 = Math.abs(b.v - a.v);
    const swing2 = Math.abs(c.v - b.v);
    if (swing1 < threshold || swing2 < threshold) continue;
    // The darker of the two states the flash moves between.
    if (Math.min(a.v, b.v, c.v) >= 0.8) continue;
    hits.push(b.i);
  }
  return hits;
}

/** The most flashes that fall inside any one second. Two opposing changes make one flash, so hits are halved (rounded up). */
export function maxFlashesPerSecond(frameIdx, fps) {
  let best = 0;
  let start = 0;
  for (let end = 0; end < frameIdx.length; end++) {
    while (frameIdx[end] - frameIdx[start] >= fps) start++;
    best = Math.max(best, end - start + 1);
  }
  return Math.ceil(best / 2);
}

/**
 * Runs ffmpeg on the file and reports { status: 'passed' | 'flashing' | 'unavailable', maxPerSecond }.
 * 'unavailable' when ffmpeg cannot be run or fails (the upload is then accepted and marked unchecked).
 */
export function analyseFlashes(filePath, { ffmpeg = 'ffmpeg', timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    const args = [
      '-v', 'error', '-i', filePath, '-t', String(MAX_SECONDS), '-an',
      '-vf', `fps=${ANALYSE_FPS},scale=${FRAME_W}:${FRAME_H},format=gray`,
      '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1',
    ];
    let child;
    try {
      child = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      resolve({ status: 'unavailable' });
      return;
    }
    const chunks = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (c) => chunks.push(c));
    child.on('error', () => { clearTimeout(timer); resolve({ status: 'unavailable' }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        resolve({ status: 'unavailable' });
        return;
      }
      const lums = frameLuminances(Buffer.concat(chunks), FRAME_W * FRAME_H);
      const maxPerSecond = maxFlashesPerSecond(flashFrames(lums), ANALYSE_FPS);
      resolve({ status: maxPerSecond > FLASH_MAX_PER_SECOND ? 'flashing' : 'passed', maxPerSecond });
    });
  });
}

/** Flash result kept on the entry: 'flashing' or 'unchecked' (no ffmpeg), or null when it passed. */
export function flashStatusOf(flashCheck) {
  if (flashCheck?.status === 'flashing') return 'flashing';
  if (flashCheck?.status === 'unavailable') return 'unchecked';
  return null;
}

/** The warning text shown to the uploader, or null. Never a refusal. */
export function flashWarningText(flashCheck) {
  if (flashCheck?.status === 'flashing') {
    return `The video flashes up to ${flashCheck.maxPerSecond} times in one second; WCAG 2.3.1 allows three. It is uploaded with a warning.`;
  }
  if (flashCheck?.status === 'unavailable') {
    return 'Flashing could not be checked (the server cannot run ffmpeg). The video is uploaded unchecked.';
  }
  return null;
}
