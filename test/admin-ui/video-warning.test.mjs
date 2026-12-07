import test from 'node:test';
import assert from 'node:assert/strict';
import { videoNeedsAlternative } from '../../public/admin/helpers.js';
import { MESSAGES, LANGS } from '../../public/admin/i18n.js';

test('admin: a video with no alt, description or track is flagged; any one of them clears it', () => {
  assert.equal(videoNeedsAlternative({ kind: 'video' }), true);
  assert.equal(videoNeedsAlternative({ kind: 'video', alt: '   ' }), true);
  assert.equal(videoNeedsAlternative({ kind: 'video', alt: 'Pastori alttarilla' }), false);
  assert.equal(videoNeedsAlternative({ kind: 'video', description: 'Pastori puhuu' }), false);
  assert.equal(videoNeedsAlternative({ kind: 'video', description: '  ' }), true);
  assert.equal(videoNeedsAlternative({ kind: 'video', captionsLang: 'fi' }), false);
  assert.equal(videoNeedsAlternative({ kind: 'video', descriptionsLang: 'sv' }), false);
});

test('admin: images and missing entries are never flagged by the video warning', () => {
  assert.equal(videoNeedsAlternative({ kind: 'image' }), false);
  assert.equal(videoNeedsAlternative(undefined), false);
});

test('admin: the captions warning text exists in all languages', () => {
  for (const lang of LANGS) assert.ok(MESSAGES[lang]['captions.warn'], lang);
});
