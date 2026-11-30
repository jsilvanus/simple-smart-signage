import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { analyseFlashes, flashFrames, maxFlashesPerSecond, turningPoints } from '../../src/media/flash.mjs';

function hasFfmpeg() {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; }
}
const FFMPEG = hasFfmpeg();

/** Square-wave luminance: `period` seconds per cycle at `fps` frames per second. */
function square(period, seconds, fps = 30) {
  const n = Math.round(seconds * fps);
  const out = [];
  for (let i = 0; i < n; i++) out.push((i / fps) % period < period / 2 ? 0.95 : 0.05);
  return out;
}

test('a fast on/off pattern at five cycles a second counts as five or six flashes', () => {
  const lums = square(0.2, 4);
  // Rounded up at the edge of a window: five cycles can count as five or six flashes. Never fewer.
  const n = maxFlashesPerSecond(flashFrames(lums), 30);
  assert.ok(n >= 5 && n <= 6, `got ${n}`);
});

test('a slow pattern of two cycles a second stays under the limit', () => {
  const lums = square(0.5, 4);
  assert.equal(maxFlashesPerSecond(flashFrames(lums), 30), 2);
});

test('small changes below 10% are not swings', () => {
  const lums = [];
  for (let i = 0; i < 120; i++) lums.push(i % 2 ? 0.5 : 0.55);
  assert.equal(turningPoints(lums).length, 2);
  assert.equal(maxFlashesPerSecond(flashFrames(lums), 30), 0);
});

test('a bright picture that only dims is not a flash (darker level above 0.8)', () => {
  const lums = square(0.2, 2).map((v) => 0.85 + v * 0.1);
  assert.equal(maxFlashesPerSecond(flashFrames(lums), 30), 0);
});

test('unavailable when ffmpeg cannot run', async () => {
  const res = await analyseFlashes(fileURLToPath(import.meta.url), { ffmpeg: '/nonexistent/ffmpeg' });
  assert.equal(res.status, 'unavailable');
});

test('real video: a flashing clip is flagged and a calm clip passes', { skip: !FFMPEG }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flash-'));
  const flashing = path.join(dir, 'flash.mp4');
  const calm = path.join(dir, 'calm.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=160x90:r=30:d=4',
    '-vf', "geq=lum='if(lt(mod(T,0.2),0.1),255,0)':cb=128:cr=128", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', flashing]);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x3366aa:s=160x90:r=30:d=4',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', calm]);
  try {
    const bad = await analyseFlashes(flashing);
    assert.equal(bad.status, 'flashing');
    assert.ok(bad.maxPerSecond > 3);
    const good = await analyseFlashes(calm);
    assert.equal(good.status, 'passed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
