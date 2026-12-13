// printId on push (docs/print.md): valid ids are stored on the entry, invalid ones are refused with 422 INVALID_PRINT_ID
// before anything is downloaded. Harness follows test/push/push.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import httpNode from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createMemoryStorage } from '../../src/storage/index.mjs';
import { createState } from '../../src/state/index.mjs';
import { createAuth, testing as authTesting } from '../../src/auth/index.mjs';
import { createDownloader } from '../../src/download/index.mjs';
import { registerPushRoutes } from '../../src/api/push.mjs';
import { startTestServer, http } from '../helpers/server.mjs';

const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('0000000d49484452', 'hex'),
  Buffer.alloc(32, 0xaa),
]);

async function startFixtureServer(routes) {
  const srv = httpNode.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const handler = routes[u.pathname];
    if (!handler) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    await handler(req, res, u);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  return {
    base: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        srv.close(() => resolve());
        srv.closeAllConnections?.();
      }),
  };
}

async function setupEnv(t) {
  const fakeCanva = authTesting.createFakeCanva();
  const dlServer = await startFixtureServer({
    '/img.png': (req, res) => {
      res.writeHead(200, { 'content-type': 'image/png', 'content-length': PNG_BYTES.length });
      res.end(PNG_BYTES);
    },
  });
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sissi-print-test-'));
  const env = {
    SISSI_PUBLIC_PATH: '/signage',
    SISSI_CANVA_APP_ID: 'app-1',
    SISSI_CANVA_ALLOWED_BRANDS: 'brand-allowed',
    SISSI_PUSH_KEY: 'secret-push-key',
    SISSI_CORS_ORIGINS: 'https://app.canva.com',
    SISSI_DOWNLOAD_HOSTS: '127.0.0.1,canva.com',
    SISSI_ALLOW_PRIVATE_DOWNLOADS: '1',
  };
  const storage = createMemoryStorage();
  const state = createState(storage);
  await state.createScreen({ id: 'kirkko', name: 'Kirkko', kind: 'view', embed: {} });
  const auth = createAuth(
    {
      canva: { appId: env.SISSI_CANVA_APP_ID, allowedBrands: ['brand-allowed'] },
      pushKey: env.SISSI_PUSH_KEY,
      corsOrigins: env.SISSI_CORS_ORIGINS.split(','),
    },
    { fetch: fakeCanva.jwksFetch },
  );
  const srv = await startTestServer(env, { storage, state, auth, download: null });
  srv.ctx.download = createDownloader(srv.config, { tmpDir });
  registerPushRoutes(srv.ctx.router, srv.ctx);

  t.after(async () => {
    await srv.ctx.push.waitForIdle();
    await srv.close();
    await dlServer.close();
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  });
  return { srv, state, dlServer, token: 'secret-push-key' };
}

const post = (s, body) =>
  http(s.srv.base, '/signage/api/v1/push', {
    method: 'POST',
    headers: { authorization: `Bearer ${s.token}` },
    body,
  });

test('a valid printId on a page is stored on the entry', async (t) => {
  const s = await setupEnv(t);
  const url = `${s.dlServer.base}/img.png`;
  for (const printId of ['esite-42', 'ABC_def-1', '3f2504e0-4f89-11d3-9a0c-0305e82c3301']) {
    const r = await post(s, { screenId: 'kirkko', title: 'T', pages: [{ url, headline: 'Esite', printId }] });
    assert.equal(r.status, 202, `${printId}: ${r.text}`);
  }
  await s.srv.ctx.push.waitForIdle();
  const screen = await s.state.getScreen('kirkko');
  // The pushes run concurrently, so the order of the entries is not fixed.
  assert.deepEqual(
    screen.entries.map((e) => e.printId).sort(),
    ['3f2504e0-4f89-11d3-9a0c-0305e82c3301', 'ABC_def-1', 'esite-42'],
  );
});

test('a single-page push may name its printId at body level, like designId', async (t) => {
  const s = await setupEnv(t);
  const r = await post(s, { screenId: 'kirkko', title: 'T', printId: 'esite-body', pages: [{ url: `${s.dlServer.base}/img.png` }] });
  assert.equal(r.status, 202, r.text);
  await s.srv.ctx.push.waitForIdle();
  const screen = await s.state.getScreen('kirkko');
  assert.equal(screen.entries[0].printId, 'esite-body');
});

test('an invalid printId is refused with 422 INVALID_PRINT_ID on the page and at body level', async (t) => {
  const s = await setupEnv(t);
  const url = `${s.dlServer.base}/img.png`;
  const bad = ['has space', 'a/b', 'a?leaflet=1', 'ä', 'x'.repeat(65), 12, { id: 'x' }];
  for (const printId of bad) {
    const page = await post(s, { screenId: 'kirkko', title: 'T', pages: [{ url, printId }] });
    assert.equal(page.status, 422, JSON.stringify(printId));
    assert.equal(page.json.error.code, 'INVALID_PRINT_ID');
    const body = await post(s, { screenId: 'kirkko', title: 'T', printId: 'bad id', pages: [{ url }] });
    assert.equal(body.status, 422);
    assert.equal(body.json.error.code, 'INVALID_PRINT_ID');
  }
  await s.srv.ctx.push.waitForIdle();
  const screen = await s.state.getScreen('kirkko');
  assert.equal(screen.entries.length, 0, 'nothing was stored');
});

test('empty printId means none; with several pages a body-level printId does not reach every page', async (t) => {
  const s = await setupEnv(t);
  const url = `${s.dlServer.base}/img.png`;
  const r = await post(s, { screenId: 'kirkko', title: 'T', printId: 'esite-all', pages: [{ url, printId: '' }, { url }] });
  assert.equal(r.status, 202, r.text);
  await s.srv.ctx.push.waitForIdle();
  const screen = await s.state.getScreen('kirkko');
  assert.deepEqual(screen.entries.map((e) => e.printId), [null, null]);
});
