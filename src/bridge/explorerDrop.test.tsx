import { expect, open, test } from 'nsh/test';
import { dirname, imageUrl, join } from './nativeFiles';

async function desktop() {
  const app = await open('./ExplorerDropTestApp.tsx', { platform: 'windows', width: 1440, height: 1000 });
  await app.waitFor('id:project-tree >> text:b.txt', { timeout: 15000 });
  const nodes = app.layoutTree();
  for (const node of nodes) {
    if (node.testID?.startsWith('tree-row:') && node.testID.endsWith('/b.txt')) {
      const root = dirname(node.testID.slice('tree-row:'.length));
      const row = (path: string) => 'id:tree-row:' + join(root, path) + ' >> role:treeitem';
      const expand = async (path: string) => {
        await app.press(row(path));
        await app.keyboard.press('Enter');
      };
      return { app, root, row, expand };
    }
    nodes.push(...node.children);
  }
  throw new Error('Missing project tree row');
}

test('Explorer drag: a preview follows a file moved into an empty directory', async () => {
  const { app, row, expand } = await desktop();
  await app.press(row('b.txt'));
  await app.waitFor('id:opened:b.txt');
  await app.drag(row('b.txt'), row('empty'));
  await app.waitFor('id:opened:empty/b.txt');
  expect(app.count(row('b.txt'))).toBe(0);
  await expand('empty');
  await app.waitFor(row('empty/b.txt'));
  expect(app.count('id:opened:b.txt')).toBe(0);
});

test('Explorer drag: a collision preserves both originals and does not stop the next selected file', async () => {
  const { app, row, expand } = await desktop();
  await app.press(row('a.txt'));
  await app.waitFor('id:opened:a.txt');
  await app.keyboard.down('Control');
  await app.press(row('b.txt'));
  await app.keyboard.up('Control');
  expect(app.accessibility(row('a.txt'))?.selected).toBe(true);
  expect(app.accessibility(row('b.txt'))?.selected).toBe(true);
  await app.drag(row('a.txt'), row('archive'));
  await app.waitFor('有 1 个项目没能移动，目标文件夹中可能已有同名项目。');
  expect(app.count(row('a.txt'))).toBe(1);
  expect(app.count(row('b.txt'))).toBe(0);
  await expand('archive');
  await app.waitFor(row('archive/b.txt'));
  expect(app.count(row('archive/a.txt'))).toBe(1);
});

test('Explorer drag: a denied sibling drop never falls through to the project root', async () => {
  const { app, row, expand } = await desktop();
  await expand('cards');
  await app.waitFor(row('cards/sub'));
  await expand('cards/sub');
  await app.waitFor(row('cards/sub/leaf.txt'));
  await app.drag(row('cards/sub/leaf.txt'), row('cards/sub/other.txt'));
  expect(app.count(row('leaf.txt'))).toBe(0);
  expect(app.count(row('cards/sub/leaf.txt'))).toBe(1);
});

test('Explorer external drop: an empty folder receives the copy, not its parent', async () => {
  const { app, root, row, expand } = await desktop();
  const uri = imageUrl(join(dirname(root), 'incoming.txt'));
  await app.dropFiles(row('empty'), [uri]);
  expect(app.count(row('incoming.txt'))).toBe(0);
  await app.waitFor('已复制 1 个项目到该文件夹。');
  await expand('empty');
  await app.waitFor(row('empty/incoming.txt'));
  expect(app.count('id:opened:incoming.txt')).toBe(0);
  await app.dropFiles(row('empty/incoming.txt'), [imageUrl(join(dirname(root), 'missing.txt')), uri]);
  await app.waitFor('有 1 个项目复制失败。');
  await app.waitFor(row('empty/incoming (2).txt'));
  expect(app.count(row('empty/incoming.txt'))).toBe(1);
  expect(app.count(row('incoming (2).txt'))).toBe(0);
});

test('Explorer filter: find an unopened nested file, preview it and clear without persisting expansion', async () => {
  const { app, row, expand } = await desktop();
  expect(app.count(row('cards/sub'))).toBe(0);
  await app.press('id:explorer-filter-open');
  await app.type('id:explorer-filter', 'le?f.txt');
  await app.waitFor(row('cards/sub/leaf.txt'));
  expect(app.count(row('cards/sub/other.txt'))).toBe(0);
  await app.press(row('cards/sub/leaf.txt'));
  await app.waitFor('id:opened:cards/sub/leaf.txt');
  await app.clear('id:explorer-filter');
  await app.type('id:explorer-filter', 'cards');
  await app.waitFor(row('cards'));
  // The ancestor's name is not part of its descendants' search text.
  expect(app.count(row('cards/sub'))).toBe(0);
  await app.clear('id:explorer-filter');
  await app.waitFor(row('b.txt'));
  expect(app.count(row('cards/sub'))).toBe(0);
  await expand('cards');
  await app.waitFor(row('cards/sub'));
  expect(app.count(row('cards/sub/leaf.txt'))).toBe(0);
}, 60000);
