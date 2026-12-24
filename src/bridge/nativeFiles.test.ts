import { expect, test } from 'nsh/test';
import { OpenCardNative } from 'opencard-native';
import { explorer, imageUrl, join, normalize } from './nativeFiles';

test('native copy: literal URI names, mixed results and rejection leave original files untouched', async () => {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  try {
    const home = normalize(JSON.parse(ws.desktop(true)).home);
    const root = join(home, 'project');
    const target = join(root, 'empty');
    const name = 'a %20#1.txt';
    const source = join(home, name);
    const copy = join(target, 'a %20#1 (2).txt');
    const original = 'raw\r\n  未知字段\n';
    ws.fileAction('mkdir', target, '');
    ws.fileAction('mkdir', join(root, '.opencard'), '');
    ws.fileAction('create', source, original);
    ws.fileAction('create', join(target, name), 'existing');
    await ws.activateProject(root);
    const tree = explorer(ws, () => root, () => true, () => []);
    const result = await tree.importFiles([imageUrl(root), imageUrl(join(home, 'missing.txt')), imageUrl(source)], target);
    expect(result?.added).toEqual([copy]);
    expect(result?.skipped).toEqual([root]);
    expect(result?.failed.map(item => item.path)).toEqual([join(home, 'missing.txt')]);
    expect(ws.readFile(copy)).toBe(original);
    expect(ws.readFile(source)).toBe(original);
    expect(ws.readFile(join(target, name))).toBe('existing');
    expect(await tree.importFiles([imageUrl(source)], home)).toBe(undefined);
    expect(await tree.importFiles([imageUrl(source)], join(root, '.opencard'))).toBe(undefined);
    expect(ws.fileKind(join(root, '.opencard/' + name))).toBe('');
  } finally {
    stream.close();
    ws.dispose();
    stream.dispose();
  }
});
