import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { LANGS, MESSAGES, detectLang, t } from '../../public/admin/i18n.js';

const HTML = fs.readFileSync(fileURLToPath(new URL('../../public/admin/index.html', import.meta.url)), 'utf8');

test('every admin language has the same message keys', () => {
  const fi = Object.keys(MESSAGES.fi).sort();
  for (const lang of LANGS) {
    assert.deepEqual(Object.keys(MESSAGES[lang]).sort(), fi, `keys of ${lang} differ from fi`);
    for (const [key, value] of Object.entries(MESSAGES[lang])) {
      assert.ok(String(value).trim().length > 0, `${lang}.${key} is empty`);
    }
  }
});

test('every key used in index.html exists in Finnish', () => {
  const used = new Set();
  for (const m of HTML.matchAll(/data-i18n="([^"]+)"/g)) used.add(m[1]);
  for (const m of HTML.matchAll(/data-i18n-attrs="([^"]+)"/g)) {
    for (const pair of m[1].split(';')) used.add(pair.split(':')[1]);
  }
  for (const key of used) assert.ok(key in MESSAGES.fi, `missing fi key: ${key}`);
});

test('language choice: saved value, then browser language, then Finnish', () => {
  const store = (v) => ({ getItem: () => v });
  assert.equal(detectLang(store('sv'), 'en-US'), 'sv');
  assert.equal(detectLang(store(null), 'sv-FI'), 'sv');
  assert.equal(detectLang(store(null), 'de-DE'), 'fi');
  assert.equal(detectLang(store('xx'), 'en'), 'en');
  assert.equal(detectLang({ getItem() { throw new Error('blocked'); } }, 'en'), 'en');
  assert.equal(detectLang(undefined, undefined), 'fi');
});

test('translation falls back to Finnish, then to the key', () => {
  assert.equal(t('en', 'dialog.save'), 'Save');
  assert.equal(t('de', 'dialog.save'), 'Tallenna');
  assert.equal(t('sv', 'no.such.key'), 'no.such.key');
});

test('every key the admin script looks up exists in Finnish', () => {
  const app = fs.readFileSync(fileURLToPath(new URL('../../public/admin/app.js', import.meta.url)), 'utf8');
  const keys = new Set([...app.matchAll(/\btr\('([^']+)'/g)].map((m) => m[1]));
  assert.ok(keys.size > 20, 'expected the script to use translated messages');
  for (const key of keys) assert.ok(key in MESSAGES.fi, `missing fi key: ${key}`);
});

test('tr() fills placeholders in the current language', async () => {
  const mod = await import('../../public/admin/i18n.js');
  mod.applyI18n({ documentElement: {}, title: '', querySelectorAll: () => [], getElementById: () => null }, 'sv');
  assert.equal(mod.tr('msg.pushLive', { pushId: 'p1' }), 'Push p1 visas nu.');
  mod.applyI18n({ documentElement: {}, title: '', querySelectorAll: () => [], getElementById: () => null }, 'en');
  assert.equal(mod.tr('msg.pushLive', { pushId: 'p1' }), 'Push p1 is live.');
});
