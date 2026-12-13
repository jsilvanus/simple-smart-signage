// Tap-to-print on views (docs/print.md): printId validation and storage, the print flag, the public outputs,
// and the "Tulosta" link in the runtime (href, labels, target size, focus pause). The browser part is skipped
// when no Chromium is available; set SISSI_CHROMIUM to its path to run it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createMemoryStorage } from '../../src/storage/index.mjs';
import { createState, StateError, validatePrintFlag } from '../../src/state/index.mjs';
import { createAuth, testing } from '../../src/auth/index.mjs';
import { registerViewRoutes } from '../../src/api/views.mjs';
import { registerReadRoutes } from '../../src/api/read.mjs';
import { validatePrintId, sanitisePrintId, validateItemText, PRINT_ID_RE } from '../../src/views/embed.mjs';
import { startTestServer, http, testConfig } from '../helpers/server.mjs';

const RUNTIME = fs.readFileSync(fileURLToPath(new URL('../../src/views/runtime.js', import.meta.url)), 'utf8');
const CHROME = process.env.SISSI_CHROMIUM || '/opt/pw-browsers/chromium';
const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const SIPSI = 'https://parish.example/sipsi/p/tok123';

async function setup(env = {}) {
  const storage = createMemoryStorage();
  const state = createState(storage);
  const fakeCanva = testing.createFakeCanva({});
  const mergedEnv = { SISSI_CANVA_APP_ID: 'app-test', SISSI_CANVA_ALLOWED_BRANDS: 'brand-ok', ...env };
  const auth = createAuth(testConfig(mergedEnv), { fetch: fakeCanva.jwksFetch });
  const srv = await startTestServer(mergedEnv, { storage, state, auth });
  registerViewRoutes(srv.ctx.router, srv.ctx);
  registerReadRoutes(srv.ctx.router, srv.ctx);
  return { ...srv, state, fakeCanva };
}

// ---------------------------------------------------------------- printId validation (pure)

test('printId: 1-64 letters, digits, hyphens or underscores; a UUID passes; absent or empty means none', () => {
  for (const ok of ['esite-42', 'ABC_def-1', 'a', 'x'.repeat(64), '3f2504e0-4f89-11d3-9a0c-0305e82c3301']) {
    assert.equal(validatePrintId(ok), ok, ok);
    assert.equal(PRINT_ID_RE.test(ok), true, ok);
  }
  assert.equal(validatePrintId(undefined), null);
  assert.equal(validatePrintId(null), null);
  assert.equal(validatePrintId(''), null);
});

test('printId: anything else is refused with 422 INVALID_PRINT_ID', () => {
  for (const bad of ['has space', 'a/b', 'a?b=1', 'ä', 'x'.repeat(65), 123, { id: 'a' }, ['a'], '../etc']) {
    assert.throws(
      () => validatePrintId(bad),
      (e) => e.code === 'INVALID_PRINT_ID' && e.status === 422,
      JSON.stringify(bad),
    );
  }
});

test('item text carries printId through validation and refuses a bad one with INVALID_PRINT_ID', () => {
  assert.equal(validateItemText({ printId: 'esite-7' }).printId, 'esite-7');
  assert.equal(validateItemText({}).printId, null);
  assert.throws(() => validateItemText({ printId: 'bad id' }), (e) => e.code === 'INVALID_PRINT_ID' && e.status === 422);
});

test('embed sanitiser keeps a printId only when it matches the pattern', () => {
  assert.equal(sanitisePrintId('esite-7'), 'esite-7');
  for (const bad of ['bad id', 'a/b', '', null, undefined, 12, 'x'.repeat(65), '<script>']) {
    assert.equal(sanitisePrintId(bad), null, String(bad));
  }
});

test('print flag: a boolean, default false; screens refuse it', () => {
  assert.equal(validatePrintFlag(undefined), false);
  assert.equal(validatePrintFlag(true), true);
  assert.throws(() => validatePrintFlag('yes'), (e) => e instanceof StateError && e.code === 'INVALID_SCREEN');
});

// ---------------------------------------------------------------- state: storage and flags

test('state: the view print flag defaults to false, can be set on a view, and is refused on a screen', async () => {
  const s = await setup();
  try {
    const v = await s.state.createScreen({ id: 'kirkko', name: 'Kirkko', kind: 'view', embed: {} });
    assert.equal(v.print, false);
    assert.equal((await s.state.getViewDoc('kirkko')).print, false);

    await s.state.updateScreen('kirkko', { print: true });
    assert.equal((await s.state.getViewDoc('kirkko')).print, true);
    assert.equal((await s.state.getScreen('kirkko')).print, true);

    await assert.rejects(
      () => s.state.createScreen({ id: 'lobby', name: 'Aula', print: true }),
      (e) => e instanceof StateError && e.code === 'INVALID_SCREEN',
    );
    await s.state.createScreen({ id: 'aula', name: 'Aula' });
    await assert.rejects(
      () => s.state.updateScreen('aula', { print: true }),
      (e) => e instanceof StateError && e.code === 'INVALID_SCREEN',
    );
  } finally {
    await s.close();
  }
});

test('state: a text edit sets and clears printId; a bad printId is refused and leaves the entry unchanged', async () => {
  const s = await setup();
  try {
    await s.state.createScreen({ id: 'kirkko', name: 'Kirkko', kind: 'view', embed: {} });
    await s.state.applyPush('kirkko', {
      pushId: 'p1', title: 'T', mode: 'replace', enabled: true,
      items: [{ kind: 'image', mediaId: 'aaa', ext: 'png', seconds: 5, headline: 'Tervetuloa', printId: 'esite-1' }],
    });
    let screen = await s.state.getScreen('kirkko');
    const entryId = screen.entries[0].entryId;
    assert.equal(screen.entries[0].printId, 'esite-1');

    await assert.rejects(
      () => s.state.setEntryText('kirkko', entryId, { printId: 'bad id' }),
      (e) => e.code === 'INVALID_PRINT_ID' && e.status === 422,
    );
    screen = await s.state.getScreen('kirkko');
    assert.equal(screen.entries[0].printId, 'esite-1');

    await s.state.setEntryText('kirkko', entryId, { printId: null });
    screen = await s.state.getScreen('kirkko');
    assert.equal(screen.entries[0].printId, null);
    assert.equal(screen.entries[0].headline, 'Tervetuloa', 'other text is kept');
  } finally {
    await s.close();
  }
});

// ---------------------------------------------------------------- public outputs

test('playlist.json: printUrl only for a view with print on and SISSI_SIPSI_URL set; entries carry printId', async () => {
  const s = await setup({ SISSI_SIPSI_URL: SIPSI });
  try {
    await s.state.createScreen({ id: 'kirkko', name: 'Kirkko', kind: 'view', embed: {} });
    await s.state.createScreen({ id: 'muu', name: 'Muu', kind: 'view', embed: {} });
    await s.state.updateScreen('kirkko', { print: true });
    const item = { kind: 'image', mediaId: 'aaa', ext: 'png', seconds: 5, headline: 'Esite', printId: 'esite-9' };
    await s.state.applyPush('kirkko', { pushId: 'p1', title: 'T', mode: 'replace', enabled: true, items: [item] });
    await s.state.applyPush('muu', { pushId: 'p2', title: 'T', mode: 'replace', enabled: true, items: [{ ...item, printId: 'esite-9' }] });

    const on = await http(s.base, '/v/kirkko/playlist.json');
    assert.equal(on.status, 200);
    assert.equal(on.json.printUrl, SIPSI);
    assert.equal(on.json.entries[0].printId, 'esite-9');

    const off = await http(s.base, '/v/muu/playlist.json');
    assert.equal(off.json.printUrl, null, 'print is off for this view');
    assert.equal(off.json.entries[0].printId, 'esite-9', 'the id itself is only a leaflet reference');
  } finally {
    await s.close();
  }
});

test('playlist.json: no printUrl when SISSI_SIPSI_URL is unset, even with print on', async () => {
  const s = await setup({});
  try {
    await s.state.createScreen({ id: 'kirkko', name: 'Kirkko', kind: 'view', embed: {}, print: true });
    const r = await http(s.base, '/v/kirkko/playlist.json');
    assert.equal(r.status, 200);
    assert.equal(r.json.printUrl, null);
    assert.ok(!r.text.includes('sipsi'), 'no SiPSi address in the payload');
  } finally {
    await s.close();
  }
});

test('GET /api/v1/screens/:id lists printId next to link, for the editor', async () => {
  const s = await setup({ SISSI_CANVA_ALLOWED_BRANDS: 'brand-ok' });
  try {
    await s.state.createScreen({ id: 'kirkko', name: 'Kirkko', kind: 'view', embed: {} });
    await s.state.applyPush('kirkko', {
      pushId: 'p1', title: 'T', mode: 'replace', enabled: true,
      items: [{ kind: 'image', mediaId: 'aaa', ext: 'png', seconds: 5, printId: 'esite-3' }],
    });
    const token = s.fakeCanva.signToken({ brandId: 'brand-ok', aud: 'app-test' });
    const r = await http(s.base, '/api/v1/screens/kirkko', { headers: { authorization: `Bearer ${token}` } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.entries[0].printId, 'esite-3');
    assert.equal(r.json.entries[0].link, null);
  } finally {
    await s.close();
  }
});

// ---------------------------------------------------------------- runtime (Chromium)

const skip = !fs.existsSync(CHROME) && !process.env.SISSI_CHROMIUM;

async function withPage(lang, markup, body, arg) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'], headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html lang="${lang}"><body>${markup}<script>${RUNTIME}</script></body></html>`);
    return await page.evaluate(body, arg);
  } finally {
    await browser.close();
  }
}

const ENTRIES = [
  { entryId: 'a', kind: 'image', url: GIF, seconds: 30, alt: 'Kirkko', headline: 'Tervetuloa', printId: 'esite-1' },
  { entryId: 'b', kind: 'image', url: GIF, seconds: 30, alt: 'Urut', headline: 'Virsi', printId: null },
];

test('the Tulosta link shows only when the view has printUrl and the slide has printId', { skip }, async () => {
  const out = await withPage('fi', '<div id="host"></div>', ({ entries, printUrl }) => {
    window.SissiViews.render(document.getElementById('host'), { entries, version: 1, printUrl }, { type: 'carousel', options: { dots: false } }, {});
    return [...document.querySelectorAll('a.sv-print')].map((a) => a.getAttribute('href') !== null);
  }, { entries: ENTRIES, printUrl: SIPSI });
  assert.deepEqual(out, [true], 'one link: the slide with a printId');

  const noUrl = await withPage('fi', '<div id="host"></div>', (entries) => {
    window.SissiViews.render(document.getElementById('host'), { entries, version: 1, printUrl: null }, { type: 'carousel' }, {});
    return document.querySelectorAll('a.sv-print').length;
  }, ENTRIES);
  assert.equal(noUrl, 0, 'no printUrl, no button');
});

test('the Tulosta href has the leaflet id, kiosk flag and an encoded return address; ? or & by the URL', { skip }, async () => {
  const run = (printUrl) => withPage('fi', '<div id="host"></div>', ({ entries, printUrl }) => {
    window.SissiViews.render(document.getElementById('host'), { entries, version: 1, printUrl }, { type: 'carousel', options: { dots: false, autoplay: false } }, {});
    const a = document.querySelector('a.sv-print');
    return { href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel'), here: location.href };
  }, { entries: [{ ...ENTRIES[0], printId: 'esite 1&x' }], printUrl });

  const plain = await run(SIPSI);
  assert.equal(plain.href, `${SIPSI}?leaflet=${encodeURIComponent('esite 1&x')}&kiosk=1&return=${encodeURIComponent(plain.here)}`);
  assert.equal(plain.target, null, 'same tab');
  assert.equal(plain.rel, 'noopener');

  const withQuery = await run('https://parish.example/sipsi/p/tok?lang=fi');
  assert.ok(withQuery.href.startsWith('https://parish.example/sipsi/p/tok?lang=fi&leaflet=esite'), withQuery.href);
});

test('labels: Tulosta (fi), Skriv ut (sv), Print (en), Finnish for an unknown language; aria-label has the headline', { skip }, async () => {
  const labelFor = (lang) => withPage(lang, '<div id="host"></div>', (entries) => {
    window.SissiViews.render(document.getElementById('host'), { entries, version: 1, printUrl: 'https://h.example/p' }, { type: 'carousel', options: { dots: false, autoplay: false } }, {});
    const a = document.querySelector('a.sv-print');
    return { text: a.textContent, label: a.getAttribute('aria-label') };
  }, ENTRIES);
  assert.deepEqual(await labelFor('fi'), { text: 'Tulosta', label: 'Tulosta: Tervetuloa' });
  assert.deepEqual(await labelFor('sv'), { text: 'Skriv ut', label: 'Skriv ut: Tervetuloa' });
  assert.deepEqual(await labelFor('en'), { text: 'Print', label: 'Print: Tervetuloa' });
  assert.equal((await labelFor('de')).text, 'Tulosta');
});

test('the Tulosta link is a 44 px target with a visible focus ring', { skip }, async () => {
  const out = await withPage('en', '<div id="host"></div>', (entries) => {
    window.SissiViews.render(document.getElementById('host'), { entries, version: 1, printUrl: 'https://h.example/p' }, { type: 'carousel', options: { dots: false, autoplay: false } }, {});
    const a = document.querySelector('.sv-slide.is-on a.sv-print');
    const r = a.getBoundingClientRect();
    a.focus();
    return { w: r.width, h: r.height, focusOutline: getComputedStyle(a).outlineStyle, focused: document.activeElement === a };
  }, ENTRIES);
  assert.ok(out.w >= 44 && out.h >= 44, `target ${out.w}x${out.h} is below 44px`);
  assert.equal(out.focused, true);
  assert.notEqual(out.focusOutline, 'none', 'focus ring is visible');
});

test('auto-advance does not move on while the Tulosta link has focus', { skip }, async () => {
  // Four one-second slides, each with a link. Unpaused, two to three advances happen in 2.5 s, which is never a
  // multiple of four, so a moving carousel always ends on a different slide than where it started.
  const quick = [0, 1, 2, 3].map((n) => ({ entryId: 'q' + n, kind: 'image', url: GIF, seconds: 1, headline: 'Dia ' + n, printId: 'esite-' + n }));
  const out = await withPage('en', '<div id="host"></div>', (entries) => {
    window.SissiViews.render(document.getElementById('host'), { entries, version: 1, printUrl: 'https://h.example/p' }, { type: 'carousel', options: { dots: false, autoplay: true } }, {});
    const shown = () => document.querySelector('.sv-slide.is-on').getAttribute('aria-label');
    const start = shown();
    document.querySelector('.sv-slide.is-on a.sv-print').focus();
    return new Promise((resolve) => {
      setTimeout(() => {
        const whileFocused = shown();
        document.activeElement.blur();
        setTimeout(() => resolve({ start, whileFocused, afterBlur: shown() }), 2500);
      }, 2500);
    });
  }, quick);
  assert.equal(out.whileFocused, out.start, 'the carousel stays on the slide with focus');
  assert.notEqual(out.afterBlur, out.start, 'it advances again once focus leaves');
});
