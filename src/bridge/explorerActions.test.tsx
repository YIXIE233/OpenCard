import { expect, open, test } from 'nsh/test';
import { dirname, imageUrl, join } from './nativeFiles';

// Use the headless clipboard. The files, project and shell are the same ones used by the drag journeys.
test('Explorer context menu follows multi-selection through a refresh and a partial move', async () => {
  const app = await open('./ExplorerDropTestApp.tsx', { platform: 'windows', width: 1440, height: 1000 });
  const file = (name: string) => 'id:project-tree >> text:' + name;
  await app.waitFor(file('b.txt'), { timeout: 15000 });
  await app.press(file('a.txt'));
  await app.waitFor('id:opened:a.txt');
  await app.keyboard.down('Control');
  await app.press(file('b.txt'));
  await app.keyboard.up('Control');
  await app.rightClick(file('a.txt'));
  expect(app.menu()?.map(item => item.label)).toEqual([
    '重命名', '在文件管理器中显示', '复制相对路径', '复制绝对路径', '移到回收站 > 将选中的 2 个条目移到回收站',
  ]);
  expect(app.menu()?.[0]?.disabled).toBe(true);
  await app.chooseMenuItem('复制相对路径');
  expect(app.clipboard()).toBe('a.txt\nb.txt');
  await app.rightClick(file('b.txt'));
  await app.chooseMenuItem('复制绝对路径');
  const paths = app.clipboard()!.split('\n');
  const root = dirname(paths[0]!);
  expect(root.endsWith('/project')).toBe(true);
  expect(paths).toEqual([join(root, 'a.txt'), join(root, 'b.txt')]);
  await app.dropFiles(file('empty'), [imageUrl(join(dirname(root), 'incoming.txt'))]);
  await app.waitFor('已复制 1 个项目到该文件夹。');
  await app.rightClick(file('a.txt'));
  await app.chooseMenuItem('复制相对路径');
  expect(app.clipboard()).toBe('a.txt\nb.txt');
  expect(app.count('id:opened:b.txt')).toBe(0);
  await app.drag(file('a.txt'), file('archive'));
  await app.waitFor('有 1 个项目没能移动，目标文件夹中可能已有同名项目。');
  await app.rightClick(file('a.txt'));
  expect(app.menu()?.[0]?.disabled).toBe(false);
  await app.chooseMenuItem('复制相对路径');
  expect(app.clipboard()).toBe('a.txt');
});
