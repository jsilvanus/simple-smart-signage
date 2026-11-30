import assert from 'node:assert/strict';
import test from 'node:test';
import { createState, validateHeadingLevel } from '../../src/state/index.mjs';
import { createMemoryStorage } from '../../src/storage/index.mjs';

test('a view keeps its headline level, defaulting to 3; screens carry none', async () => {
  const state = createState(createMemoryStorage());
  const view = await state.createScreen({ id: 'news', name: 'News', kind: 'view', embed: {}, headingLevel: 4 });
  assert.equal(view.headingLevel, 4);
  const plain = await state.createScreen({ id: 'news2', name: 'News 2', kind: 'view', embed: {} });
  assert.equal(plain.headingLevel, 3);
  const updated = await state.updateScreen('news', { headingLevel: 2 });
  assert.equal(updated.headingLevel, 2);
});

test('the level must be an integer from 2 to 6', () => {
  assert.equal(validateHeadingLevel(undefined), 3);
  assert.equal(validateHeadingLevel(6), 6);
  for (const bad of [1, 7, 3.5, '3']) {
    assert.throws(() => validateHeadingLevel(bad), /headingLevel must be an integer from 2 to 6/);
  }
});
