// Accessibility of the public view runtime (names, roles, language, controls, target sizes), checked in Chromium.
// Skipped when no Chromium is available; set SISSI_CHROMIUM to its path to run it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const RUNTIME = fs.readFileSync(fileURLToPath(new URL('../../src/views/runtime.js', import.meta.url)), 'utf8');
const CHROME = process.env.SISSI_CHROMIUM || '/opt/pw-browsers/chromium';
const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const ENTRIES = [
  { entryId: 'a', kind: 'image', url: GIF, seconds: 30, alt: 'Kirkko', headline: 'Tervetuloa', link: 'https://example.fi/' },
  { entryId: 'b', kind: 'image', url: GIF, seconds: 30, alt: '', link: 'https://example.fi/x' },
  { entryId: 'c', kind: 'image', url: GIF, seconds: 30, alt: 'Urut', caption: 'Virsi 12' },
];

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

const skip = !fs.existsSync(CHROME) && !process.env.SISSI_CHROMIUM;

test('carousel: named region, slide positions, localised controls and labelled dots', { skip }, async () => {
  const out = await withPage('sv', '<div id="host" lang="sv"></div>', (entries) => {
    const host = document.getElementById('host');
    window.SissiViews.render(host, { entries, version: 1 }, { type: 'carousel', options: { dots: true, autoplay: false } }, {});
    const q = (sel) => document.querySelector(sel);
    const slides = [...document.querySelectorAll('.sv-slide')].map((s) => s.getAttribute('aria-label'));
    return {
      region: q('.sv-stage').getAttribute('role') + ':' + q('.sv-stage').getAttribute('aria-label'),
      slides,
      prev: q('.sv-prev').getAttribute('aria-label'),
      next: q('.sv-next').getAttribute('aria-label'),
      dots: [...document.querySelectorAll('.sv-dot')].map((d) => d.getAttribute('aria-label')),
      dotWidth: q('.sv-dot').getBoundingClientRect().width,
      lang: q('.sissi-view').getAttribute('lang'),
      headingLevel: q('.sv-headline').getAttribute('aria-level'),
      headingRole: q('.sv-headline').getAttribute('role'),
      linkName: document.querySelectorAll('a')[1].getAttribute('aria-label'),
      linkText: document.querySelector('.sv-sr').textContent,
      pause: q('.sv-pause'),
    };
  }, ENTRIES);
  assert.equal(out.region, 'region:Bildkarusell');
  assert.deepEqual(out.slides, ['1 / 3', '2 / 3', '3 / 3']);
  assert.equal(out.prev, 'Föregående');
  assert.equal(out.next, 'Nästa');
  assert.deepEqual(out.dots, ['Visa bild 1', 'Visa bild 2', 'Visa bild 3']);
  assert.ok(out.dotWidth >= 24, `dot hit area ${out.dotWidth}px is below 24px`);
  assert.equal(out.lang, 'sv');
  assert.equal(out.headingRole, 'heading');
  assert.equal(out.headingLevel, '3');
  assert.equal(out.linkName, 'Öppna länken (öppnas i en ny flik)');
  assert.equal(out.linkText, ' (öppnas i en ny flik)');
  assert.equal(out.pause, null, 'no pause control when autoplay is off');
});

test('autoplay carousel has a pause control that switches its label', { skip }, async () => {
  const out = await withPage('en', '<div id="host"></div>', (entries) => {
    window.SissiViews.render(document.getElementById('host'), { entries, version: 1 }, { type: 'carousel', options: { dots: false } }, {});
    const btn = document.querySelector('.sv-pause');
    const before = btn.getAttribute('aria-label');
    btn.click();
    const paused = btn.getAttribute('aria-label');
    btn.click();
    return { before, paused, after: btn.getAttribute('aria-label') };
  }, ENTRIES);
  assert.equal(out.before, 'Pause slide changes');
  assert.equal(out.paused, 'Resume slide changes');
  assert.equal(out.after, 'Pause slide changes');
});

test('gallery is a labelled list and falls back to Finnish for an unknown language', { skip }, async () => {
  const out = await withPage('de', '<div id="host"></div>', (entries) => {
    window.SissiViews.render(document.getElementById('host'), { entries, version: 1 }, { type: 'gallery' }, {});
    const grid = document.querySelector('.sv-grid');
    return {
      role: grid.getAttribute('role'),
      label: grid.getAttribute('aria-label'),
      items: [...grid.children].map((c) => c.getAttribute('role')),
      lang: document.querySelector('.sissi-view').getAttribute('lang'),
    };
  }, ENTRIES);
  assert.equal(out.role, 'list');
  assert.equal(out.label, 'Kuvagalleria');
  assert.deepEqual(out.items, ['listitem', 'listitem', 'listitem']);
  assert.equal(out.lang, 'fi', 'an unsupported language falls back to Finnish');
});
