// Admin edit of an entry's printId (docs/print.md): PATCH sets it, null clears it, a bad value is 422 INVALID_PRINT_ID.
// Harness follows test/admin/admin.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerAdminRoutes } from '../../src/api/admin.mjs';
import { createState } from '../../src/state/index.mjs';
import { createMemoryStorage } from '../../src/storage/index.mjs';
import { http, startTestServer } from '../helpers/server.mjs';

const ADMIN_PASSWORD = 'correct-horse-battery-staple';

async function setupAdminServer() {
  const storage = createMemoryStorage();
  const state = createState(storage);
  const srv = await startTestServer(
    { SISSI_ADMIN_PASSWORD: ADMIN_PASSWORD, SISSI_PUSH_KEY: 'push-secret-key', SISSI_PUBLIC_PATH: '/signage' },
    { storage, state },
  );
  registerAdminRoutes(srv.ctx.router, srv.ctx);
  return { ...srv, state };
}

async function loginCookie(base) {
  const res = await http(base, '/signage/api/v1/admin/login', {
    method: 'POST',
    body: { password: ADMIN_PASSWORD },
  });
  assert.equal(res.status, 204, 'admin login');
  return res.headers.get('set-cookie').split(';')[0];
}

test('admin PATCH sets, clears and refuses the entry printId', async (t) => {
  const srv = await setupAdminServer();
  t.after(srv.close);
  const cookie = await loginCookie(srv.base);
  const headers = { cookie, 'x-sissi-admin': '1' };

  await srv.state.createScreen({ id: 'kirkko', name: 'Kirkko', kind: 'view', embed: {} });
  await srv.state.applyPush('kirkko', {
    pushId: 'p1', title: 'T', mode: 'replace', enabled: true,
    items: [{ kind: 'image', mediaId: 'aaa', ext: 'png', seconds: 5, headline: 'Esite' }],
  });
  const entryId = (await srv.state.getScreen('kirkko')).entries[0].entryId;
  const url = `/signage/api/v1/admin/screens/kirkko/entries/${entryId}`;

  const set = await http(srv.base, url, { method: 'PATCH', headers, body: { printId: 'esite-5' } });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.json.printId, 'esite-5');

  const bad = await http(srv.base, url, { method: 'PATCH', headers, body: { printId: 'esite 5' } });
  assert.equal(bad.status, 422);
  assert.equal(bad.json.error.code, 'INVALID_PRINT_ID');
  assert.equal((await srv.state.getScreen('kirkko')).entries[0].printId, 'esite-5', 'a refused edit changes nothing');

  const cleared = await http(srv.base, url, { method: 'PATCH', headers, body: { printId: null } });
  assert.equal(cleared.status, 200, cleared.text);
  assert.equal(cleared.json.printId, null);
});
