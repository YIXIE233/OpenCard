import { expect, open, test } from 'nsh/test';

test('refreshing tree records during inline rename preserves the caret and the uncommitted draft', async () => {
  const app = await open('./TreeTestApp.tsx', { platform: 'linux', width: 500, height: 480 });
  await app.press('Item 0');
  await app.keyboard.press('f2');
  await app.waitFor('id:tree-rename');
  await app.clear('id:tree-rename');
  await app.keyboard.press('a');
  expect(app.value('id:tree-rename')).toBe('a');
  await app.hover('id:refresh');
  await app.waitFor('Updated sibling');
  await app.keyboard.press('b');
  expect(app.value('id:tree-rename')).toBe('ab');
  await app.keyboard.press('Enter');
  expect(app.texts('id:committed')).toEqual(['ab']);
});

test('tree virtualizes, switches filtered roots and exposes roving selection', async () => {
  const app = await open('./TreeTestApp.tsx', { platform: 'windows', width: 500, height: 480 });
  expect(app.shows('Item 0')).toBe(true);
  expect(app.shows('Item 198')).toBe(false);
  await app.press('Filter');
  expect(app.shows('Item 0')).toBe(false);
  await app.press('Item 198');
  expect(app.texts('result')).toEqual(['Item 198']);
  await app.press('Clear');
  await app.waitFor('id:tree-row:Item 198');
  await app.press('Reveal');
  await app.waitFor('id:tree-row:Item 150');
  await app.press('Item 151');
  expect(app.texts('result')).toEqual(['Item 151']);
  await app.press('Filter');
  await app.waitFor('id:tree-row:Item 198');
  await app.press('Clear');
  await app.waitFor('id:tree-row:Item 151');
});

test('expanding an unrelated branch respects manual scroll; a hidden selection waits for its parent', async () => {
  const app = await open('./TreeTestApp.tsx', { platform: 'windows', width: 500, height: 480 });
  await app.press('Reveal');
  await app.waitFor('id:tree-row:Item 150');
  await app.scroll('id:tree', -6000);
  await app.waitFor('id:tree-row:Item 0');
  await app.press('Expand first');
  await app.waitFor('id:tree-row:First child');
  expect(app.texts('result')).toEqual(['Item 150']);
  expect(app.shows('id:tree-row:Item 150')).toBe(false);

  await app.press('Select hidden');
  expect(app.texts('result')).toEqual(['Late child']);
  expect(app.shows('id:tree-row:Item 0')).toBe(true);
  await app.press('Expand last');
  await app.waitFor('id:tree-row:Late child');
  expect(app.shows('id:tree-row:Item 0')).toBe(false);
});

test('keyboard navigation moves focus across virtualized pages and wraps to the first row', async () => {
  const app = await open('./TreeTestApp.tsx', { platform: 'linux', width: 500, height: 480 });
  for (let i = 0; i < 3; i++) await app.keyboard.press('tab');
  await app.keyboard.press('down');
  await app.keyboard.press('Enter');
  expect(app.texts('result')).toEqual(['Item 1']);
  await app.keyboard.press('End');
  await app.waitFor('id:tree-row:Item 199');
  await app.keyboard.press('Enter');
  expect(app.texts('result')).toEqual(['Item 199']);
  await app.keyboard.press('down');
  await app.waitFor('id:tree-row:Item 0');
  await app.keyboard.press('Enter');
  expect(app.texts('result')).toEqual(['Item 0']);
});
