import { expect, open, test } from 'nsh/test';
import { resolveEditorType } from './editorResolver';
import {
  classifyExternalOpenPath, collectSupportedExternalOpenPaths, dispatchExternalOpenPaths, routeExternalOpenPaths,
} from './externalOpen';
import {
  WORKSPACE_DIRECTORY_PAGE_SIZE, buildWorkspaceTreeData, formatWorkspaceChildCountBadge,
  sortWorkspaceDirectoryEntries,
} from './workspaceTree';
import type { WorkspaceDirectoryEntry } from './workspaceTree';
import { planProjectEntryDrop, WorkspaceExplorerController } from './workspaceController';
import type { WorkspaceEditorResolution } from './editorResolver';
import type { ExternalOpenRoute } from './externalOpen';
import { FAKE_WORKSPACE_ROOT, createFakeWorkspacePorts } from './workspaceTestHarness';

test('external open dispatches a mixed OS batch in order without decoding raw filenames', async () => {
  const events: string[] = [];
  const record = (kind: string) => async (route: ExternalOpenRoute) => {
    await Promise.resolve();
    events.push(kind + ':' + route.path);
    if (kind === 'template') throw new Error('Failed to open');
  };
  const result = await dispatchExternalOpenPaths(
    ['a%20b.ocdocument', 'm.ocblock', 'c.octemplate', 'd.ocpack', '.opencard/project.json', 'ignore.txt'],
    { onCard: record('card'), onBlock: record('block'), onTemplate: record('template'),
      onPackage: record('package'), onProjectResource: record('json') }, 'D:/root',
  );
  expect(events.join('|')).toBe('card:D:/root/a%20b.ocdocument|block:D:/root/m.ocblock|template:D:/root/c.octemplate|'
    + 'package:D:/root/d.ocpack|json:D:/root/.opencard/project.json');
  expect(result.failed[0]?.route.kind).toBe('template');
  expect(result.opened.length).toBe(4);
});
import {
  isManagedWorkspacePath, isValidEntryName, normalizeWorkspacePath, resolveDotSegments,
} from './workspacePaths';

const ROOT = FAKE_WORKSPACE_ROOT;

test('editor resolver maps every extension to its exact baseline editor', () => {
  const cases: [string, string][] = [
    ['D:/x/notes.txt', 'monaco'],
    ['D:/x/.opencard/project.json', 'project-config'],
    ['D:/x/.gitignore', 'gitignore'],
    ['D:/x/.gitattributes', 'monaco'],
    ['D:/x/.opencard/fonts/fonts.json', 'font-registry'],
    ['D:/x/.opencard/fonts.json', 'font-registry'],
    ['D:/x/.opencard/icons/ui/icon-set.json', 'icon-registry'],
    ['D:/x/.opencard/manifest.json', 'package-manifest'],
    ['D:/x/.opencard/icons', 'icon-registry'],
    ['D:/x/.opencard/blocks/blocks.json', 'custom-block-registry'],
    ['D:/x/.opencard/locale.json', 'dictionary'],
    ['D:/x/theme.ocpack', 'package-manifest'],
    ['D:/x/.opencard/packages', 'package-manager'],
    ['D:/x/card.ocdocument', 'card-designer'],
    ['D:/x/state.ocstate', 'ocstate-editor'],
    ['D:/x/block.ocblock', 'unsupported-file'],
    ['D:/x/tpl.octemplate', 'unsupported-file'],
    ['D:/x/data.json', 'monaco'],
    ['D:/x/package.json', 'monaco'],
    ['D:/x/readme.md', 'monaco'],
    ['D:/x/a.ts', 'monaco'], ['D:/x/a.tsx', 'monaco'],
    ['D:/x/a.js', 'monaco'], ['D:/x/a.jsx', 'monaco'],
    ['D:/x/a.mjs', 'monaco'], ['D:/x/a.cjs', 'monaco'],
    ['D:/x/a.vue', 'monaco'], ['D:/x/a.html', 'monaco'],
    ['D:/x/a.css', 'monaco'], ['D:/x/a.scss', 'monaco'],
    ['D:/x/a.sass', 'monaco'], ['D:/x/a.less', 'monaco'],
    ['D:/x/a.woff', 'font-preview'], ['D:/x/a.woff2', 'font-preview'],
    ['D:/x/a.ttf', 'font-preview'], ['D:/x/a.otf', 'font-preview'],
    ['D:/x/a.ttc', 'font-preview'], ['D:/x/a.otc', 'font-preview'],
    ['D:/x/a.png', 'image-preview'], ['D:/x/a.jpg', 'image-preview'],
    ['D:/x/a.jpeg', 'image-preview'], ['D:/x/a.gif', 'image-preview'],
    ['D:/x/a.webp', 'image-preview'], ['D:/x/a.svg', 'image-preview'],
    ['D:/x/doc.pdf', 'pdf-preview'],
    ['D:/x/.env', 'monaco'],
    ['D:/x/blob.bin', 'unsupported-file'],
    ['D:/x/CARD.OCDOCUMENT', 'card-designer'],
  ];
  for (const [path, editorId] of cases) {
    expect(resolveEditorType(path, 'D:/x').editorId).toBe(editorId);
  }
  const card = resolveEditorType('D:/x/card.ocdocument');
  expect(card.previewable).toBe(true);
  expect(card.diff).toBe('document');
  expect(resolveEditorType('D:/x/pkg.ocpack').fileTypeId).toBe('opencard-resource-package');
});

test('external-open classifier covers extensions, internal JSON, UNC and cwd-relative paths', () => {
  expect(classifyExternalOpenPath('D:/a/b.ocdocument')).toBe('card');
  expect(classifyExternalOpenPath('D:/a/b.OCBLOCK')).toBe('custom-block');
  expect(classifyExternalOpenPath('//server/share/a.ocpack')).toBe('resource-package');
  expect(classifyExternalOpenPath('D:/a/b.octemplate')).toBe('template');
  expect(classifyExternalOpenPath('D:/p/.opencard/manifest.json')).toBe('project-resource');
  expect(classifyExternalOpenPath('D:/p/.opencard/project.json')).toBe('project-resource');
  expect(classifyExternalOpenPath('D:/p/fonts/fonts.json')).toBe(null);
  expect(classifyExternalOpenPath('D:/a/notes.txt')).toBe(null);
  const collected = collectSupportedExternalOpenPaths(
    ['rel.ocdocument', 'nope.txt', 'D:/x/a.ocpack', '../outside.ocblock'], ROOT,
  );
  expect(collected).toEqual([
    'D:/Project/rel.ocdocument', 'D:/x/a.ocpack', 'D:/outside.ocblock',
  ]);
  const routes = routeExternalOpenPaths(['//server/share/theme.ocpack']);
  expect(routes.length).toBe(1);
  expect(routes[0]?.kind).toBe('resource-package');
  expect(routes[0]?.resolution.editorId).toBe('package-manifest');
});

test('path helpers normalize UNC, resolve dot segments and flag managed paths', () => {
  const bs = String.fromCharCode(92);
  const unc = bs + bs + 'server' + bs + 'share' + bs + 'a' + bs + bs + 'b.ocpack';
  expect(normalizeWorkspacePath(unc)).toBe('//server/share/a/b.ocpack');
  expect(normalizeWorkspacePath('\\\\?\\UNC\\server\\share\\x')).toBe('//server/share/x');
  expect(normalizeWorkspacePath('\\\\?\\D:\\Tutorial\\exports\\Cards.pdf')).toBe('D:/Tutorial/exports/Cards.pdf');
  expect(resolveDotSegments('D:/Project/cards/../cards/x.txt'))
    .toBe('D:/Project/cards/x.txt');
  expect(resolveDotSegments('/')).toBe('/');
  expect(resolveDotSegments('//host/share/a/../b')).toBe('//host/share/b');
  expect(resolveDotSegments('D:/')).toBe('D:/');
  expect(isManagedWorkspacePath(ROOT, ROOT + '/.opencard/project.json')).toBe(true);
  expect(isManagedWorkspacePath(ROOT, ROOT + '/.opencard/packages/theme.ocpack')).toBe(false);
  expect(isManagedWorkspacePath(ROOT, ROOT + '/cards/a.txt')).toBe(false);
  expect(isValidEntryName('card.ocdocument')).toBe(true);
  expect(isValidEntryName('bad/name')).toBe(false);
  expect(isValidEntryName('has<>chars')).toBe(false);
  expect(isValidEntryName('trailing ')).toBe(false);
  expect(isValidEntryName('con.txt')).toBe(false);
});

test('tree sort is directory-first natural order and the badge caps at 99+', () => {
  const entry = (name: string, isDirectory = false): WorkspaceDirectoryEntry =>
    ({ name, isDirectory, isFile: !isDirectory, isSymlink: false });
  const sorted = sortWorkspaceDirectoryEntries([
    entry('card10.ocdocument'), entry('Alpha', true), entry('card2.ocdocument'), entry('beta.txt'),
  ]).map(e => e.name);
  expect(sorted).toEqual(['Alpha', 'beta.txt', 'card2.ocdocument', 'card10.ocdocument']);
  expect(formatWorkspaceChildCountBadge(0)).toBe('0');
  expect(formatWorkspaceChildCountBadge(99)).toBe('99');
  expect(formatWorkspaceChildCountBadge(100)).toBe('99+');
  expect(formatWorkspaceChildCountBadge(450)).toBe('99+');
  expect(WORKSPACE_DIRECTORY_PAGE_SIZE).toBe(256);
});

test('buildWorkspaceTreeData hides dotfiles, marks managed nodes and shows unread badges', () => {
  const many: WorkspaceDirectoryEntry = {
    name: 'many', isDirectory: true, isFile: false, isSymlink: false,
    visibleChildren: 100, hiddenChildren: 3,
  };
  const entries = new Map<string, readonly WorkspaceDirectoryEntry[]>([
    [ROOT, [
      many,
      { name: '.opencard', isDirectory: true, isFile: false, isSymlink: false },
      { name: '.secret', isDirectory: true, isFile: false, isSymlink: false },
      { name: 'a.txt', isDirectory: false, isFile: true, isSymlink: false },
    ]],
  ]);
  const built = buildWorkspaceTreeData({
    rootPath: ROOT, entriesByDirectory: entries, loadedDirs: new Set([ROOT]),
    loadingDirs: new Set(), failedDirs: new Map(), hideDotFiles: true, selectedKeys: [],
  });
  expect(built.byPath.get(ROOT + '/.secret')).toBe(undefined);
  expect(built.byPath.get(ROOT + '/many')?.childCount).toBe(100);
  expect(formatWorkspaceChildCountBadge(built.byPath.get(ROOT + '/many')?.childCount ?? 0))
    .toBe('99+');
  const managedNode = built.data.items.get(ROOT + '/.opencard');
  expect(managedNode?.renamable).toBe(false);
  expect(managedNode?.draggable).toBe(false);
  expect(built.data.items.get(ROOT + '/a.txt')?.renameSelection).toEqual({ start: 0, end: 1 });
});

test('controller paginates 300 entries and caps unread child counts at 100', async () => {
  const fake = createFakeWorkspacePorts();
  const controller = new WorkspaceExplorerController(fake.ports, { rootPath: ROOT });
  await controller.loadRoot();
  const manyEntry = controller.entriesByDirectory.get(ROOT)
    ?.find(e => e.name === 'many');
  expect(manyEntry?.visibleChildren).toBe(100);
  const beforeLoad = controller.buildTreeData();
  expect(beforeLoad.byPath.get(ROOT + '/many')?.childCount).toBe(100);
  await controller.ensureExpanded(ROOT + '/many');
  expect(controller.entriesByDirectory.get(ROOT + '/many')?.length).toBe(300);
  expect(fake.pageSizes.every(n => n <= WORKSPACE_DIRECTORY_PAGE_SIZE)).toBe(true);
  expect(fake.pageSizes.some(n => n === WORKSPACE_DIRECTORY_PAGE_SIZE)).toBe(true);
});

test('parallel directory requests share one cursor and refresh removes stale nodes', async () => {
  const fake = createFakeWorkspacePorts();
  const controller = new WorkspaceExplorerController(fake.ports, { rootPath: ROOT });
  const first = controller.loadRoot();
  const second = controller.loadRoot();
  expect(first === second).toBe(true);
  await Promise.all([first, second]);
  expect(fake.pageSizes.length).toBe(1);
  const directory = ROOT + '/cards';
  const target = directory + '/alpha.txt';
  await controller.ensureExpanded(directory);
  controller.setSelectedKeys([target]);
  expect(controller.typeByPath.has(target)).toBe(true);
  await fake.ports.trashPath(target);
  await controller.refreshDirectory(directory);
  expect(controller.typeByPath.has(target)).toBe(false);
  expect(controller.selectedKeys).toEqual([]);
});

test('controller creates, renames, trashes, reveals and opens with available-name rules', async () => {
  const fake = createFakeWorkspacePorts();
  const opened: [string, WorkspaceEditorResolution][] = [];
  const controller = new WorkspaceExplorerController(fake.ports, {
    rootPath: ROOT,
    onOpenEntry: (path, resolution) => { opened.push([path, resolution]); },
  });
  await controller.loadRoot();
  await controller.ensureExpanded(ROOT + '/cards');
  const folder1 = await controller.createFolderWithAvailableName(ROOT);
  const folder2 = await controller.createFolderWithAvailableName(ROOT);
  expect(folder1).toBe(ROOT + '/new-folder');
  expect(folder2).toBe(ROOT + '/new-folder (2)');
  const file1 = await controller.createFileWithAvailableName(ROOT + '/cards');
  const file2 = await controller.createFileWithAvailableName(ROOT + '/cards');
  expect(file1).toBe(ROOT + '/cards/untitled.ocdocument');
  expect(file2).toBe(ROOT + '/cards/untitled (2).ocdocument');
  const card2 = ROOT + '/cards/card2.ocdocument';
  controller.setSelectedKeys([card2]);
  const renamed = await controller.renameEntry(card2, 'card-two.ocdocument');
  expect(renamed).toBe(ROOT + '/cards/card-two.ocdocument');
  expect(controller.selectedKeys).toEqual([renamed]);
  expect(fake.files.has(renamed)).toBe(true);
  let threw = false;
  try { await controller.renameEntry(renamed, 'bad/name'); } catch { threw = true; }
  expect(threw).toBe(true);
  threw = false;
  try { await controller.renameEntry(renamed, 'card10.ocdocument'); } catch { threw = true; }
  expect(threw).toBe(true);
  threw = false;
  try { await controller.renameEntry(ROOT + '/.opencard/project.json', 'x.json'); }
  catch { threw = true; }
  expect(threw).toBe(true);
  await controller.revealEntry(renamed);
  await controller.openWithDefaultAppEntry(renamed);
  expect(fake.revealed).toEqual([renamed]);
  expect(fake.openedWithDefault).toEqual([renamed]);
  await controller.trashEntries([ROOT + '/cards/alpha.txt']);
  expect(fake.trashed).toEqual([ROOT + '/cards/alpha.txt']);
  expect(fake.files.has(ROOT + '/cards/alpha.txt')).toBe(false);
  threw = false;
  try { await controller.trashEntries([ROOT + '/.opencard/project.json']); }
  catch { threw = true; }
  expect(threw).toBe(true);
  const resolution = await controller.openEntry(ROOT + '/cards/card10.ocdocument');
  expect(resolution?.editorId).toBe('card-designer');
  expect(opened.map(([p]) => p)).toEqual([ROOT + '/cards/card10.ocdocument']);
});

test('write intents reject root, cross-project and managed destinations before calling the host', async () => {
  const fake = createFakeWorkspacePorts();
  const controller = new WorkspaceExplorerController(fake.ports, { rootPath: ROOT });
  for (const path of [ROOT, 'D:/Outside', ROOT + '/cards/../outside', ROOT + '/.OpenCard/project.json']) {
    let refused = false;
    try { await controller.trashEntries([path]); } catch { refused = true; }
    expect(refused).toBe(true);
  }
  expect(fake.trashed).toEqual([]);
  let refused = false;
  try { await controller.importExternalFiles(['C:/other/.opencard']); } catch { refused = true; }
  expect(refused).toBe(true);
});

test('drop plans resolve row edges, blank space, managed paths and mixed directory selections', () => {
  const folders = new Set(['/p/cards', '/p/cards/sets', '/p/images']);
  const plan = (keys: string[], targetKey: string | null, position: 'inside' | 'before' | 'after' = 'inside') =>
    planProjectEntryDrop('/p', path => folders.has(path), { keys, targetKey, position });
  for (const position of ['inside', 'before', 'after'] as const) {
    expect(plan(['/p/a.txt'], '/p/cards/fire.txt', position)).toEqual({
      directory: '/p/cards', moves: [{ from: '/p/a.txt', to: '/p/cards/a.txt' }],
    });
  }
  expect(plan([], '/p/cards/sets', 'after')).toEqual({ directory: '/p/cards', moves: [] });
  expect(plan(['/p/cards/a.txt'], null)).toEqual({ directory: '/p', moves: [{ from: '/p/cards/a.txt', to: '/p/a.txt' }] });
  expect(plan(['/p/cards', '/p/cards/sets', '/p/images/x.png', '/p/a.txt', '/p/.opencard'], '/p/images')).toEqual({
    directory: '/p/images', moves: [{ from: '/p/cards', to: '/p/images/cards' }, { from: '/p/a.txt', to: '/p/images/a.txt' }],
  });
  expect(plan(['/p/cards'], '/p/cards/sets')).toBe('self');
  expect(plan(['/p/a.txt'], '/p/b.txt')).toBe('same');
  expect(plan(['/p/.opencard/project.json'], '/p/cards')).toBe('managed');
  for (const target of ['/p/.opencard', '/p', '/p/../outside', '/p2']) expect(plan([], target)).toBe('managed');
});

test('controller imports external files, skips symlinks and plans internal moves', async () => {
  const fake = createFakeWorkspacePorts();
  const controller = new WorkspaceExplorerController(fake.ports, { rootPath: ROOT });
  await controller.loadRoot();
  await controller.ensureExpanded(ROOT + '/cards');
  await controller.createFile(ROOT, 'incoming.txt');
  const imported = await controller.importExternalFiles([
    'D:/Incoming/incoming.txt', 'D:/Incoming/sub', 'D:/Incoming/link.txt',
    'D:/Incoming/incoming.ocdocument',
  ], null);
  expect(imported.added).toContain(ROOT + '/incoming (2).txt');
  expect(imported.added).toContain(ROOT + '/sub');
  expect(fake.files.has(ROOT + '/sub/deep.txt')).toBe(true);
  expect(imported.skipped).toContain('D:/Incoming/link.txt');
  expect(fake.files.has(ROOT + '/incoming.ocdocument')).toBe(true);
  const cardPath = ROOT + '/cards/card2.ocdocument';
  expect(controller.planInternalMove([cardPath], {
    targetKey: ROOT + '/cards', position: 'inside',
  })).toBe('same');
  const plan = controller.planInternalMove([cardPath], {
    targetKey: ROOT + '/many', position: 'inside',
  });
  expect(typeof plan).toBe('object');
  if (typeof plan === 'object') {
    expect(plan.directory).toBe(ROOT + '/many');
    await controller.moveEntries(plan);
    expect(fake.files.has(ROOT + '/many/card2.ocdocument')).toBe(true);
  }
  expect(controller.planInternalMove([ROOT + '/.opencard/project.json'], {
    targetKey: ROOT, position: 'inside',
  })).toBe('managed');
  expect(controller.planInternalMove([ROOT + '/cards'], {
    targetKey: ROOT + '/cards', position: 'inside',
  })).toBe('self');
});

test('controller routes external-open paths into editors or the external handler', async () => {
  const fake = createFakeWorkspacePorts();
  const opened: [string, string][] = [];
  const external: ExternalOpenRoute[] = [];
  const controller = new WorkspaceExplorerController(fake.ports, {
    rootPath: ROOT,
    onOpenEntry: (path, resolution) => { opened.push([path, resolution.editorId]); },
    onOpenExternal: route => { external.push(route); },
  });
  await controller.loadRoot();
  const routes = controller.routeExternalOpenPaths([
    ROOT + '/cards/card2.ocdocument',
    ROOT + '/.opencard/project.json',
    'D:/Elsewhere/tpl.octemplate',
    'D:/Elsewhere/readme.txt',
  ]);
  expect(routes.length).toBe(3);
  expect(opened).toEqual([
    [ROOT + '/cards/card2.ocdocument', 'card-designer'],
    [ROOT + '/.opencard/project.json', 'project-config'],
  ]);
  expect(external.length).toBe(1);
  expect(external[0]?.kind).toBe('template');
});

test('dotfiles stay hidden in the projected tree when hideDotFiles is on', async () => {
  const fake = createFakeWorkspacePorts();
  const controller = new WorkspaceExplorerController(fake.ports, { rootPath: ROOT });
  await controller.loadRoot();
  await controller.ensureExpanded(ROOT + '/cards');
  await controller.ensureExpanded(ROOT + '/cards/nested');
  await controller.ensureExpanded(ROOT + '/.opencard');
  const built = controller.buildTreeData();
  expect(built.byPath.get(ROOT + '/cards/nested/.hidden.txt')).toBe(undefined);
  expect(built.byPath.get(ROOT + '/cards/nested/leaf.md')?.name).toBe('leaf.md');
  expect(built.byPath.get(ROOT + '/.opencard')?.managed).toBe(true);
  // The packages directory itself is reserved; its contents remain user-owned.
  expect(built.byPath.get(ROOT + '/.opencard/packages')?.managed).toBe(true);
  expect(isManagedWorkspacePath(ROOT, ROOT + '/.opencard/packages/one.ocpack')).toBe(false);
});

test('WorkspaceExplorer renders the tree and toolbar creates entries', async () => {
  const app = await open('./WorkspaceExplorerTestApp.tsx', {
    platform: 'windows', width: 520, height: 520,
  });
  await app.waitFor('id:tree-row:D:/Project/cards');
  expect(app.shows('cards')).toBe(true);
  expect(app.shows('many')).toBe(true);
  await app.press('New Folder');
  await app.waitFor('id:tree-row:D:/Project/new-folder');
  expect(app.shows('new-folder')).toBe(true);
  await app.press('New File');
  await app.waitFor('id:tree-row:D:/Project/new-folder/untitled.ocdocument');
  expect(app.shows('untitled.ocdocument')).toBe(true);
});
