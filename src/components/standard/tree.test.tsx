import { expect, open, test } from 'nsh/test';

const dragTrees = () => open('./TreeTestApp.tsx', {
  platform: 'windows', width: 500, height: 480, host: { params: { drag: true } },
});
const source = 'id:source >> id:tree-row:Pressed >> role:treeitem';
const target = 'id:source >> id:tree-row:Target >> role:treeitem';

test('a second tree with the same keys never takes the drag, even when it shares the data', async () => {
  const app = await dragTrees();
  await app.drag(source, 'id:other >> id:tree-row:Target >> role:treeitem');
  expect(app.texts('id:move-result')).toEqual(['none']);
  await app.drag(source, target);
  expect(app.texts('id:move-result')).toEqual(['source:First,Pressed:Target:inside']);
});

test('dragging from an interactive icon does not move the row or swallow the next row drag', async () => {
  const app = await dragTrees();
  await app.drag('id:source >> id:tree-row:Pressed >> id:tree-icon', target);
  expect(app.texts('id:move-result')).toEqual(['none']);
  await app.drag(source, target);
  expect(app.texts('id:move-result')).toEqual(['source:First,Pressed:Target:inside']);
});

test('pointer focus preserves a partially visible virtual row; keyboard focus reveals it', async () => {
  const app = await open('./TreeTestApp.tsx', { platform: 'windows', width: 500, height: 480,
    host: { params: { manual: true, short: true } } });
  const row = 'id:tree-row:Item 1 >> role:treeitem';
  const offset = () => app.layout(row)!.y - app.layout('id:tree')!.y;
  // The native test driver pre-scrolls presses in the outer 10% of a Scroll.
  // Keep the row's center 10 DIP inside the 88 DIP viewport, with the row still clipped.
  await app.scroll('id:tree', 36);
  const before = offset();
  expect(before).toBe(-4);
  await app.press(row);
  expect(app.texts('result')).toEqual(['Item 1']);
  expect(offset()).toBe(before);
  await app.keyboard.press('down');
  await app.keyboard.press('up');
  expect(offset()).toBe(0);
});

test('plain management tree reveals keyboard focus without selecting until Enter', async () => {
  const app = await open('./TreeTestApp.tsx', { platform: 'windows', width: 500, height: 480,
    host: { params: { plain: true, manual: true } } });
  await app.press('Item 1');
  await app.keyboard.press('End');
  const tree = app.layout('id:tree')!;
  const last = app.layout('id:tree-row:Item 11 >> role:treeitem')!;
  expect(last.clipped).toBe(false);
  expect(Math.round(last.y + last.height - tree.y)).toBe(tree.height);
  expect(app.texts('result')).toEqual(['Item 1']);
  await app.keyboard.press('Enter');
  expect(app.texts('result')).toEqual(['Item 11']);
  await app.keyboard.press('down');
  expect(app.layout('id:tree-row:Item 0')?.y).toBe(tree.y);
});

test('keyboard selection passes through toggles and range modifiers', async () => {
  const app = await open('./TreeTestApp.tsx', { platform: 'windows', width: 500, height: 480, host: { params: { multiple: true } } });
  await app.press('Item 1');
  await app.keyboard.press('down');
  await app.keyboard.press('ctrl+space');
  expect(app.texts('result')).toEqual(['Item 1,Item 2']);
  await app.keyboard.press('down');
  await app.keyboard.press('down');
  await app.keyboard.press('shift+enter');
  expect(app.texts('result')).toEqual(['Item 2,Item 3,Item 4']);
  await app.keyboard.press('Home');
  await app.keyboard.press('mod+shift+space');
  expect(app.texts('result')).toEqual(['Item 0,Item 1,Item 2,Item 3,Item 4']);
});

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
