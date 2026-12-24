import { expect, test } from 'nsh/test';
import { OpenCardNative } from 'opencard-native';
import { appOutputEntries } from '../features/logging/appOutput';
import { createShellController } from '../features/shell/controller';
import { projectManagement } from '../features/shell/explorerRows';
import { explorer, join, normalize } from './nativeFiles';
import { inspectPackage, projectPackageCatalog } from './nativePackages';

test('the shell shows the localized package error while the output keeps its code and archive path', () => {
  const shell = createShellController();
  try {
    shell.notifications.notifyAppError('OC-E3016', { path: 'broken.ocpack' }, 'zh-CN');
    expect(shell.notifications.latest()?.message).toBe('无法读取项目里的资源包');
    const entries = appOutputEntries();
    expect(entries[entries.length - 1]?.code).toBe('OC-E3016');
    expect(entries[entries.length - 1]?.detail).toContain('broken.ocpack');
  } finally { shell.dispose(); }
});

test('a package refresh finishing after disposal rejects without borrowing the closed workspace', async () => {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  try {
    const root = join(normalize(JSON.parse(ws.desktop(true)).home), 'project');
    ws.fileAction('mkdir', join(root, '.opencard/packages'), '');
    await ws.activateProject(root);
    const pending = ws.projectPackages(true);
    ws.dispose();
    let result = '';
    try { await pending; } catch (error) { result = String(error); }
    expect(result.includes('Workspace closed')).toBe(true);
  } finally {
    stream.close();
    stream.dispose();
  }
});

test('package index discards a stale error after the active project has changed', async () => {
  let resume!: () => void;
  const stalled = new Promise<void>(resolve => { resume = resolve; });
  const catalog = projectPackageCatalog({
    async projectPackages(refresh) {
      if (!refresh) return { packages: [], unreadable: [{ relative: 'one.ocpack', reason: 'corrupt' }] };
      await stalled;
      throw new Error('project changed');
    },
  });
  const old = catalog.reload('old', true);
  await catalog.reload('current', false);
  resume();
  await old;
  expect(catalog.snapshot().unreadable.map(file => file.archivePath)).toEqual(['current/one.ocpack']);
  catalog.clear();
  expect(catalog.snapshot().unreadable.length).toBe(0);
});

test('package installation copies to an available name and leaves the source and old files untouched', async () => {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  try {
    const home = normalize(JSON.parse(ws.desktop(true)).home);
    const root = join(home, 'project');
    const folder = join(root, '.opencard/packages');
    const source = join(home, 'plain.ocpack');
    const existing = join(folder, 'plain.ocpack');
    const copy = join(folder, 'plain (2).ocpack');
    const next = join(folder, 'plain (2) (2).ocpack');
    ws.fileAction('mkdir', folder, '');
    ws.fileAction('create', existing, 'broken archive');
    await ws.activateProject(root);
    await ws.packBuild(JSON.stringify({
      outputPath: source, author: 'alice', name: 'icons', version: '1.0.0',
      texts: [{ archivePath: 'test.txt', text: 'hello' }],
    }));
    const tree = explorer(ws, () => root, () => true, () => []);
    try {
      const picker = tree.captureProject();
      tree.reset([], ['readme.md']);
      expect(picker()).toBe(true);
      tree.reset([], 'activated');
      expect(await tree.installProjectPackage(source, picker)).toBe(undefined);
      expect(ws.fileKind(copy)).toBe('');
      const pending = tree.installProjectPackage(source);
      tree.reset([]);
      expect(await pending).toBe(undefined);
      expect(ws.fileKind(copy)).toBe('');
      let rejected = false;
      try { await tree.installProjectPackage(existing); } catch { rejected = true; }
      expect(rejected).toBe(true);
      expect(await tree.installProjectPackage(source)).toBe(copy);
      expect(await tree.installProjectPackage(copy)).toBe(next);
      expect(ws.readFile(existing)).toBe('broken archive');
      const pkg = await inspectPackage(ws, source);
      const copied = await inspectPackage(ws, copy);
      const again = await inspectPackage(ws, next);
      expect(pkg.fingerprint.length > 0).toBe(true);
      expect(copied.fingerprint).toBe(pkg.fingerprint);
      expect(again.fingerprint).toBe(pkg.fingerprint);
      const catalog = projectPackageCatalog(ws);
      await catalog.reload(root, true);
      expect(catalog.snapshot().unreadable.map(pkg => pkg.archivePath)).toEqual([existing]);
      expect(catalog.snapshot().packages.length).toBe(2);
      const group = projectManagement(root, catalog.snapshot(), true, true);
      expect(group.children.get(folder)).toEqual([next, copy, existing]);
      expect(group.items.get(folder)?.tail).toMatchObject({ key: 'project-package-add', disabled: false });
      for (const key of [copy, next, existing]) {
        expect(group.items.get(key)?.draggable).toBe(false);
        expect(group.items.get(key)?.renamable).toBe(true);
      }
      expect(group.items.get(next)?.tail).toContain('alice/icons@1.0.0');
      expect(group.items.get(copy)?.tail).not.toContain('alice/icons@1.0.0');
      expect(group.items.get(existing)?.tail).not.toContain('alice/icons@1.0.0');
    } finally { tree.dispose(); }
  } finally {
    stream.close();
    ws.dispose();
    stream.dispose();
  }
});
