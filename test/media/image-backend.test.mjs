import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createMemoryStorage } from '../../src/storage/index.mjs';
import { imageBackendFromEnv, assertImageBackendReady, createImageBackend } from '../../src/media/image-backend.mjs';
import { imageJobSpec, generateVariantsOnFleet, getVariantOnFleet, runImageJob } from '../../src/media/fleet-image.mjs';
import { testConfig } from '../helpers/server.mjs';

const SHA = 'a'.repeat(64);

async function png(width, height) {
  return sharp({ create: { width, height, channels: 3, background: { r: 10, g: 20, b: 30 } } }).png().toBuffer();
}

/** A fleet stand-in: submit() resolves with the given final snapshot. */
function fakeFleet(snapshot, seen = []) {
  return {
    async submit(spec) {
      seen.push(spec);
      return { done: Promise.resolve(snapshot), cancel: async () => {} };
    },
  };
}

function inline(name, buf, extra = {}) {
  return { name, uri: 'inline:', base64: buf.toString('base64'), ...extra };
}

test('WORK_BACKEND defaults to local and accepts fleet', () => {
  assert.equal(imageBackendFromEnv({}).mode, 'local');
  assert.equal(imageBackendFromEnv({ WORK_BACKEND: 'Fleet', FFFLEET_URL: 'https://fleet.example.org/' }).fleetUrl, 'https://fleet.example.org');
  assert.throws(() => imageBackendFromEnv({ WORK_BACKEND: 'cloud' }), /WORK_BACKEND must be "local" or "fleet"/);
});

test('config carries the image backend and reports a bad WORK_BACKEND as a config problem', () => {
  assert.equal(testConfig({}).imageBackend.mode, 'local');
  assert.equal(testConfig({ WORK_BACKEND: 'fleet', FFFLEET_URL: 'https://f.example' }).imageBackend.mode, 'fleet');
  assert.throws(() => testConfig({ WORK_BACKEND: 'nope' }), /WORK_BACKEND/);
});

test('start-up check: fleet needs FFFLEET_URL', async () => {
  await assert.rejects(assertImageBackendReady({ mode: 'fleet', fleetUrl: null }), /FFFLEET_URL/);
  await assertImageBackendReady({ mode: 'fleet', fleetUrl: 'https://f.example' });
});

test('start-up check: local refuses to start without sharp and says how to fix it', async () => {
  const missing = async () => {
    throw Object.assign(new Error("Cannot find package 'sharp'"), { code: 'ERR_MODULE_NOT_FOUND' });
  };
  await assert.rejects(assertImageBackendReady({ mode: 'local' }, { importSharp: missing }), /LOCAL_PROCESSING=true.*WORK_BACKEND=fleet/s);
  await assertImageBackendReady({ mode: 'local' }, { importSharp: async () => ({}) });
});

test('image job spec is an image job with a stable id per source and operations', () => {
  const ops = [{ name: 'w480', resize: { width: 480, fit: 'inside', withoutEnlargement: true }, format: 'webp', quality: 82 }];
  const a = imageJobSpec({ sha256: SHA, inputUrl: 'https://s.example/media/x.png', operations: ops });
  const b = imageJobSpec({ sha256: SHA, inputUrl: 'https://s.example/media/x.png', operations: ops });
  const c = imageJobSpec({ sha256: SHA, inputUrl: 'https://s.example/media/x.png', operations: [{ ...ops[0], quality: 70 }] });
  assert.equal(a.type, 'image');
  assert.deepEqual(a.inputs, [{ name: 'source', uri: 'https://s.example/media/x.png' }]);
  assert.deepEqual(a.image.operations, ops);
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, c.id);
});

test('fleet variants: stores only sizes below the original width, as WebP', async () => {
  const storage = createMemoryStorage();
  const snap = {
    state: 'succeeded',
    outputs: [
      inline('w480', await png(480, 320), { width: 480, height: 320 }),
      inline('w720', await png(720, 480), { width: 720, height: 480 }),
      inline('w1080', await png(1000, 667), { width: 1000, height: 667 }),
      inline('w1440', await png(1000, 667), { width: 1000, height: 667 }),
      { name: 'analysis', uri: 'inline:', data: { metadata: { width: 1000, height: 667 } } },
    ],
  };
  const seen = [];
  const res = await generateVariantsOnFleet({ fleet: fakeFleet(snap, seen), sha256: SHA, inputUrl: 'https://s.example/media/x.png', storage });
  assert.equal(seen[0].type, 'image');
  assert.equal(res.width, 1000);
  assert.deepEqual(res.variants.map(v => v.width), [480, 720]);
  assert.ok(await storage.statMedia(`${SHA}-480w`, 'webp'));
  assert.ok(await storage.statMedia(`${SHA}-720w`, 'webp'));
  assert.equal(await storage.statMedia(`${SHA}-1080w`, 'webp'), null);
});

test('fleet on-demand variant returns a stream and stores it; unsupported extensions are not sent', async () => {
  const storage = createMemoryStorage();
  const buf = await png(300, 200);
  const snap = { state: 'succeeded', outputs: [inline('v', buf, { width: 300, height: 200 })] };
  const got = await getVariantOnFleet({ fleet: fakeFleet(snap), sha256: SHA, inputUrl: 'https://s.example/media/x.png', storage, variantTag: '300w', ext: 'png' });
  assert.equal(got.size, buf.length);
  assert.ok(await storage.statMedia(`${SHA}-300w`, 'png'));
  const none = await getVariantOnFleet({ fleet: fakeFleet(snap), sha256: SHA, inputUrl: 'https://s.example/x', storage, variantTag: '300w', ext: 'gif' });
  assert.equal(none, null);
});

test('a failed or timed-out fleet job is an error, not an empty result', async () => {
  const failed = fakeFleet({ state: 'failed', error: { code: 'INPUT_INVALID' }, outputs: [] });
  await assert.rejects(runImageJob({ fleet: failed, spec: { id: 'x' } }), /INPUT_INVALID/);
  const never = { submit: async () => ({ done: new Promise(() => {}), cancel: async () => {} }) };
  await assert.rejects(runImageJob({ fleet: never, spec: { id: 'y' }, timeoutMs: 20 }), /timed out/);
});

test('fleet backend falls back to local variants when the fleet cannot be reached', async () => {
  const storage = createMemoryStorage();
  const unreachable = async () => {
    throw new TypeError('fetch failed');
  };
  const backend = createImageBackend(
    { mode: 'fleet', fleetUrl: 'https://fleet.example', fleetToken: null },
    { fetch: unreachable, publicBaseUrl: 'https://sissi.example/signage' },
  );
  const input = await png(1200, 800);
  const res = await backend.variantsForUpload({ storage, sha256: SHA, ext: 'png', input });
  assert.equal(res.width, 1200);
  assert.deepEqual(res.variants.map(v => v.width), [480, 720, 1080, 1440].filter(w => w < 1200));
});

test('no fleet URL the fleet can read (not https) goes straight to the local path', async () => {
  const storage = createMemoryStorage();
  let called = false;
  const backend = createImageBackend(
    { mode: 'fleet', fleetUrl: 'https://fleet.example', fleetToken: null },
    { fetch: async () => { called = true; throw new Error('no'); }, publicBaseUrl: 'http://localhost:3000' },
  );
  const res = await backend.variantsForUpload({ storage, sha256: SHA, ext: 'png', input: await png(900, 600) });
  assert.equal(called, false);
  assert.equal(res.width, 900);
});
