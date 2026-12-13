// Tap-to-print on views (docs/print.md): printId validation and storage, the print flag, the public outputs
// (a boolean flag, never a URL), and the "Tulosta" button with its dialog in the runtime (labels, focus, Esc,
// carousel pause, no link to SiPSi). The browser part is skipped when no Chromium is available; set
// SISSI_CHROMIUM to its path to run it.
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

test('playlist.json: print is a boolean flag; no URL, even when SISSI_SIPSI_URL is still set', async () => {
  const s = await setup({ SISSI_SIPSI_URL: SIPSI });
  try {
    await s.state.createScreen({ id: 'kirkko', name: 'Kirkko', kind: 'view', embed: {} });
    await s.state.createScreen({ id: 'muu', name: 'Muu', kind: 'view', embed: {} });
    await s.state.updateScreen('kirkko', { print: true });
    const item = { kind: 'image', mediaId: 'aaa', ext: 'png', seconds: 5, headline: 'Esite', printId: 'esite-9' };
    await s.state.applyPush('kirkko', { pushId: 'p1', title: 'T', mode: 'replace', enabled: true, items: [item] });
    await s.state.applyPush('muu', { pushId: 'p2', title: 'T', mode: 'replace', enabled: true, items: [item] });

    const on = await http(s.base, '/v/kirkko/playlist.json');
    assert.equal(on.status, 200);
    assert.equal(on.json.print, true);
    assert.equal(on.json.printUrl, undefined, 'no printUrl field');
    assert.equal(on.json.entries[0].printId, 'esite-9');
    assert.ok(!on.text.includes('sipsi') && !on.text.includes('parish.example'), 'no SiPSi address in the payload');

    const off = await http(s.base, '/v/muu/playlist.json');
    assert.equal(off.json.print, false, 'print is off for this view');
    assert.equal(off.json.entries[0].printId, 'esite-9', 'the id itself is only a leaflet reference');
  } finally {
    await s.close();
  }
});

test('playlist.json: print is false by default and never carries a URL', async () => {
  const s = await setup({});
  try {
    await s.state.createScreen({ id: 'kirkko', name: 'Kirkko', kind: 'view', embed: {} });
    const r = await http(s.base, '/v/kirkko/playlist.json');
    assert.equal(r.status, 200);
    assert.equal(r.json.print, false);
    assert.equal(r.json.printUrl, undefined);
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

/** Runs `body` in a page with the runtime loaded; `body` gets the page's evaluate-able arg. */
async function withPage(lang, markup, body, arg) {
  return withBrowser(lang, markup, (page) => page.evaluate(body, arg));
}

/** Opens a page with the runtime and hands the Playwright page to `run`. */
async function withBrowser(lang, markup, run) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'], headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html lang="${lang}"><body>${markup}<script>${RUNTIME}</script></body></html>`);
    return await run(page);
  } finally {
    await browser.close();
  }
}

const ENTRIES = [
  { entryId: 'a', kind: 'image', url: GIF, seconds: 30, alt: 'Kirkko', headline: 'Tervetuloa', printId: 'esite-1' },
  { entryId: 'b', kind: 'image', url: GIF, seconds: 30, alt: 'Urut', headline: 'Virsi', printId: null },
];

/** Renders `args.entries` into #host. `args.extra` is merged into the playlist (print flag, or a legacy printUrl). */
function renderIn(args) {
  window.SissiViews.render(document.getElementById('host'), Object.assign({ entries: args.entries, version: 1 }, args.extra), args.cfg, {});
}

test('the Tulosta button shows only with print on and a printId; no anchor or SiPSi address anywhere', { skip }, async () => {
  const count = (extra, cfg = { type: 'carousel', options: { dots: false, autoplay: false } }) => withPage('fi', '<div id="host"></div>', (args) => {
    window.SissiViews.render(document.getElementById('host'), Object.assign({ entries: args.entries, version: 1 }, args.extra), args.cfg, {});
    return {
      buttons: document.querySelectorAll('button.sv-print').length,
      anchors: document.querySelectorAll('a').length,
      sipsi: document.body.innerHTML.includes('sipsi') || document.body.innerHTML.includes('parish.example'),
    };
  }, { entries: ENTRIES, extra, cfg });

  assert.deepEqual(await count({ print: true }), { buttons: 1, anchors: 0, sipsi: false }, 'one button: the slide with a printId');
  assert.deepEqual(await count({ print: false }), { buttons: 0, anchors: 0, sipsi: false }, 'print off, no button');
  assert.deepEqual(await count({}), { buttons: 0, anchors: 0, sipsi: false }, 'print absent, no button');
  // A legacy printUrl in the playlist is ignored: no link, no button without the flag.
  assert.deepEqual(await count({ printUrl: SIPSI }), { buttons: 0, anchors: 0, sipsi: false }, 'a printUrl is never used');
  assert.deepEqual(await count({ print: true, printUrl: SIPSI }, { type: 'gallery' }), { buttons: 1, anchors: 0, sipsi: false }, 'gallery too');
});

test('the dialog opens with focus inside and names the slide headline; the steps are shown', { skip }, async () => {
  const out = await withBrowser('fi', '<div id="host"></div>', async (page) => {
    await page.evaluate(renderIn, { entries: ENTRIES, extra: { print: true }, cfg: { type: 'carousel', options: { dots: false, autoplay: false } } });
    await page.click('.sv-slide.is-on button.sv-print');
    return page.evaluate(() => {
      const d = document.querySelector('dialog.sv-print-dialog');
      return {
        open: d.open,
        focusInside: d.contains(document.activeElement),
        focusedTag: document.activeElement.tagName,
        text: d.textContent,
        labelledBy: d.getAttribute('aria-labelledby'),
        title: document.getElementById(d.getAttribute('aria-labelledby')).textContent,
      };
    });
  });
  assert.equal(out.open, true);
  assert.equal(out.focusInside, true, 'focus moved into the dialog');
  assert.equal(out.focusedTag, 'BUTTON', 'focus lands on the close button');
  assert.equal(out.title, 'Tulosta esite');
  assert.ok(out.text.includes('Esite: Tervetuloa'), out.text);
  assert.ok(out.text.includes('1. Skannaa puhelimellasi tulostustarran QR-koodi'), out.text);
  assert.ok(out.text.includes('Valitse esite Tervetuloa ja paina Tulosta.'), out.text);
  assert.ok(out.text.includes('Sulje'), out.text);
});

test('the dialog has no link, no printer choice and no network call', { skip }, async () => {
  const out = await withBrowser('fi', '<div id="host"></div>', async (page) => {
    const requests = [];
    page.on('request', (r) => { if (!r.url().startsWith('data:') && !r.url().startsWith('about:')) requests.push(r.url()); });
    await page.evaluate(renderIn, { entries: ENTRIES, extra: { print: true }, cfg: { type: 'carousel', options: { dots: false, autoplay: false } } });
    const before = requests.length;
    await page.click('.sv-slide.is-on button.sv-print');
    const dlg = await page.evaluate(() => ({ links: document.querySelector('dialog').querySelectorAll('a, select, input').length }));
    return { ...dlg, newRequests: requests.length - before };
  });
  assert.deepEqual(out, { links: 0, newRequests: 0 });
});

test('Esc closes the dialog and returns focus to the Tulosta button', { skip }, async () => {
  const out = await withBrowser('fi', '<div id="host"></div>', async (page) => {
    await page.evaluate(renderIn, { entries: ENTRIES, extra: { print: true }, cfg: { type: 'carousel', options: { dots: false, autoplay: false } } });
    await page.click('.sv-slide.is-on button.sv-print');
    await page.keyboard.press('Escape');
    return page.evaluate(() => ({
      open: document.querySelector('dialog').open,
      focusedIsTrigger: document.activeElement.classList.contains('sv-print'),
      focusedLabel: document.activeElement.getAttribute('aria-label'),
    }));
  });
  assert.equal(out.open, false, 'closed by Esc');
  assert.equal(out.focusedIsTrigger, true, 'focus is back on the button');
  assert.equal(out.focusedLabel, 'Tulosta: Tervetuloa');
});

test('the Sulje button closes the dialog and returns focus to the trigger', { skip }, async () => {
  const out = await withBrowser('fi', '<div id="host"></div>', async (page) => {
    await page.evaluate(renderIn, { entries: ENTRIES, extra: { print: true }, cfg: { type: 'carousel', options: { dots: false, autoplay: false } } });
    await page.click('.sv-slide.is-on button.sv-print');
    await page.click('dialog .sv-print-close');
    return page.evaluate(() => ({ open: document.querySelector('dialog').open, focusedIsTrigger: document.activeElement.classList.contains('sv-print') }));
  });
  assert.deepEqual(out, { open: false, focusedIsTrigger: true });
});

test('the carousel holds still while the dialog is open and moves again after it closes', { skip }, async () => {
  // Four one-second slides with a printId each. Sample the visible slide every 100 ms: while the dialog is open
  // only one slide may show; after it closes the carousel must show more than one.
  const quick = [0, 1, 2, 3].map((n) => ({ entryId: 'q' + n, kind: 'image', url: GIF, seconds: 1, headline: 'Dia ' + n, printId: 'esite-' + n }));
  const out = await withBrowser('en', '<div id="host"></div>', async (page) => {
    const sample = (ms) => page.evaluate((ms) => new Promise((resolve) => {
      const seen = new Set();
      const t0 = Date.now();
      const id = setInterval(() => {
        seen.add(document.querySelector('.sv-slide.is-on').getAttribute('aria-label'));
        if (Date.now() - t0 >= ms) { clearInterval(id); resolve([...seen]); }
      }, 100);
    }), ms);
    await page.evaluate(renderIn, { entries: quick, extra: { print: true }, cfg: { type: 'carousel', options: { dots: false, autoplay: true } } });
    await page.click('.sv-slide.is-on button.sv-print');
    const whileOpen = await sample(2500);
    const stillOpen = await page.evaluate(() => document.querySelector('dialog').open);
    await page.keyboard.press('Escape');
    // Focus returns to the button, which holds the carousel (focus pause); the blur below lets the timer run again.
    await page.evaluate(() => document.activeElement.blur());
    // The click left the pointer over the stage (hover pause); move it below the 16:9 stage.
    await page.mouse.move(890, 690);
    const afterClose = await sample(3000);
    return { whileOpen, stillOpen, afterClose };
  });
  assert.equal(out.stillOpen, true);
  assert.equal(out.whileOpen.length, 1, `the carousel showed ${out.whileOpen.join(', ')} while the dialog was open`);
  assert.ok(out.afterClose.length > 1, 'it advances again once the dialog has closed');
});

test('labels: Tulosta / Skriv ut / Print, the dialog title and buttons follow the page language; Finnish for unknown', { skip }, async () => {
  const labels = (lang) => withBrowser(lang, '<div id="host"></div>', async (page) => {
    await page.evaluate(renderIn, { entries: ENTRIES, extra: { print: true }, cfg: { type: 'carousel', options: { dots: false, autoplay: false } } });
    const btn = await page.evaluate(() => {
      const a = document.querySelector('button.sv-print');
      return { text: a.textContent, label: a.getAttribute('aria-label') };
    });
    await page.click('button.sv-print');
    const dlg = await page.evaluate(() => ({
      title: document.querySelector('dialog .sv-print-title').textContent,
      close: document.querySelector('dialog .sv-print-close').textContent,
    }));
    return { ...btn, ...dlg };
  });
  assert.deepEqual(await labels('fi'), { text: 'Tulosta', label: 'Tulosta: Tervetuloa', title: 'Tulosta esite', close: 'Sulje' });
  assert.deepEqual(await labels('sv'), { text: 'Skriv ut', label: 'Skriv ut: Tervetuloa', title: 'Skriv ut broschyr', close: 'Stäng' });
  assert.deepEqual(await labels('en'), { text: 'Print', label: 'Print: Tervetuloa', title: 'Print a leaflet', close: 'Close' });
  assert.equal((await labels('de')).text, 'Tulosta');
});

test('the dialog without a headline still gives both steps', { skip }, async () => {
  const noHead = [{ entryId: 'n', kind: 'image', url: GIF, seconds: 30, printId: 'esite-5' }];
  const text = await withBrowser('en', '<div id="host"></div>', async (page) => {
    await page.evaluate(renderIn, { entries: noHead, extra: { print: true }, cfg: { type: 'single', options: { dots: false } } });
    await page.click('button.sv-print');
    return page.evaluate(() => document.querySelector('dialog').textContent);
  });
  assert.ok(text.includes('1. Scan the QR code'), text);
  assert.ok(text.includes('Choose the leaflet and press Print.'), text);
  assert.ok(!text.includes('Leaflet: '), 'no name line without a headline');
});

test('the Tulosta button is a 44 px button with a visible focus ring', { skip }, async () => {
  const out = await withPage('en', '<div id="host"></div>', (args) => {
    window.SissiViews.render(document.getElementById('host'), { entries: args.entries, version: 1, print: true }, { type: 'carousel', options: { dots: false, autoplay: false } }, {});
    const b = document.querySelector('.sv-slide.is-on button.sv-print');
    const r = b.getBoundingClientRect();
    b.focus();
    return { w: r.width, h: r.height, type: b.getAttribute('type'), focusOutline: getComputedStyle(b).outlineStyle, focused: document.activeElement === b };
  }, { entries: ENTRIES });
  assert.ok(out.w >= 44 && out.h >= 44, `target ${out.w}x${out.h} is below 44px`);
  assert.equal(out.type, 'button');
  assert.equal(out.focused, true);
  assert.notEqual(out.focusOutline, 'none', 'focus ring is visible');
});
