import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScreenPayload } from '../../public/admin/helpers.js';
import { MESSAGES, LANGS } from '../../public/admin/i18n.js';

test('admin: buildScreenPayload sends headingLevel for views only', () => {
  const view = buildScreenPayload({ kind: 'view', name: 'V', headingLevel: '4', background: '' });
  assert.equal(view.headingLevel, 4);
  const aggregate = buildScreenPayload({ kind: 'aggregate', name: 'A', headingLevel: '2', members: [] });
  assert.equal(aggregate.headingLevel, 2);
  const screen = buildScreenPayload({ kind: 'screen', name: 'S', headingLevel: '4', powerDriver: 'none' });
  assert.equal('headingLevel' in screen, false);
  const unset = buildScreenPayload({ kind: 'view', name: 'V', background: '' });
  assert.equal('headingLevel' in unset, false);
});

test('admin: heading level labels exist in all languages', () => {
  for (const lang of LANGS) {
    assert.ok(MESSAGES[lang]['dialog.headingLevel'], lang);
    assert.ok(MESSAGES[lang]['dialog.headingLevelHint'], lang);
  }
});
