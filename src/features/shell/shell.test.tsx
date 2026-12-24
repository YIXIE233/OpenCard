import { expect, open, test } from 'nsh/test';
import { menuGroups, taskProgress } from './ShellTitleBar';
import { actionChildren } from '../../components/standard/actionTypes';
import { explorerAction, expandedDirectories } from './Explorer';
import { createShellController } from './controller';
import { createAppStateStore, windowSizes } from '../app-state';
import { DEFAULT_OC_THEME, OC_THEME_REGISTRY } from '../../foundation/themes';

const desktop = { platform: 'windows', width: 1280, height: 800 } as const;
test('Welcome shows the correct logo sizes, recent cover hover emphasis and background switch', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  expect(app.layout('shell-titlebar')?.height).toBe(40);
  expect(app.layout('welcome-logo')?.width).toBe(72);
  expect(app.layout('welcome-wordmark')?.width).toBeCloseTo(99, 0);
  expect(app.shows('id:welcome-gravity')).toBe(true);
  await app.hover('id:recent:C:/Cards');
  await app.waitFor('id:welcome-wall:C:/Cards');
  expect(OC_THEME_REGISTRY[DEFAULT_OC_THEME]['--oc-welcome-cover-tile-emphasis-scale']).toBe('1.18');
  await app.hover('id:welcome-new');
  expect(app.shows('id:welcome-wall:C:/Cards')).toBe(false);
  await app.press('id:welcome-background');
  // Keep the wall mounted for the opacity-out transition.
  expect(app.shows('id:welcome-covers')).toBe(true);
  await app.press('id:welcome-background');
  expect(app.shows('id:welcome-covers')).toBe(true);
});

test('Workbench activates registered editors, splits, closes one copy and toggles sidebar and panels', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  await app.press('id:open-recent:C:/Cards');
  await app.waitFor('id:workbench');
  expect(app.texts('id:active:0')).toEqual(['Two']);
  expect(app.shows('id:dirty:0:Two')).toBe(true);
  expect(app.shows('id:tab-bar:0')).toBe(false);
  expect(app.layout('id:editor:0')!.y).toBe(app.layout('workbench')!.y);
  await app.hover('id:activate:0:Two');
  await app.press('id:split:0');
  await app.waitFor('id:pane:1');
  expect(app.shows('id:tab-bar:0')).toBe(true);
  expect(app.shows('id:tab-bar:1')).toBe(true);
  expect(app.texts('id:active:1')).toEqual(['Two']);
  await app.press('id:close:1:Two');
  await app.hover('id:activate:0:Two');
  await app.waitFor('id:split:0');
  expect(app.shows('id:pane:1')).toBe(false);
  expect(app.shows('id:tab-bar:0')).toBe(false);
  expect(app.shows('id:dirty:0:Two')).toBe(true);
  await app.press('id:explorer-filter-open');
  await app.waitFor('id:explorer-filter');
  await app.type('explorer-filter', 'Two');
  await app.press('id:toggle-sidebar');
  expect(app.shows('id:shell-sidebar')).toBe(false);
  await app.press('id:toggle-sidebar');
  expect(app.shows('id:project-tree')).toBe(true);
  expect(app.value('explorer-filter')).toBe('Two');
  await app.press('id:toggle-bottom');
  expect(app.shows('id:bottom-panel')).toBe(true);
  expect(app.shows('id:toggle-inspector')).toBe(false);
  expect(app.shows('id:project-management-tree')).toBe(true);
});

test('Single pane uses the opened editors list and keeps the file selection in sync', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  await app.press('id:open-recent:C:/Cards');
  await app.waitFor('id:opened-editors');
  const row = 'id:tree-row:C:/Cards/cards/Two.ocdocument >> role:treeitem';
  expect(app.accessibility(row)?.selected).toBe(true);
  expect(app.texts('id:activate:0:One')).toEqual(['One']);
  await app.press('id:activate:0:One');
  expect(app.texts('id:active:0')).toEqual(['One']);
  expect(app.accessibility(row)?.selected).toBe(false);
  await app.press('id:tree-row:C:/Cards/cards/Three.ocdocument >> role:treeitem');
  expect(app.texts('id:active:0')).toEqual(['Three']);
  await app.press('id:new-open-card');
  expect(app.texts('id:active:0')).toEqual(['New']);
  await app.press('id:activate:0:Two');
  expect(app.accessibility(row)?.selected).toBe(true);
  await app.press('id:activate:0:Two', { button: 'middle' });
  await app.waitFor('id:cancel-close');
  await app.press('id:cancel-close');
  expect(app.shows('id:dirty:0:Two')).toBe(true);
  expect(app.shows('id:tab-bar:0')).toBe(false);
});

test('project tree selection previews, node activation keeps, and the opened list only switches', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  await app.press('id:open-recent:C:/Cards');
  await app.waitFor('id:project-tree');
  const row = (name: string) => 'id:tree-row:C:/Cards/cards/' + name + '.ocdocument >> role:treeitem';
  await app.press(row('Three'));
  await app.press('id:activate:0:Two');
  expect(app.shows('id:opened:Three')).toBe(true);
  await app.press(row('Four'));
  expect(app.shows('id:opened:Three')).toBe(false);
  expect(app.texts('id:active:0')).toEqual(['Four']);
  expect(app.shows('id:opened:Four')).toBe(true);
  // Enter and double click pin the single-click preview through OcTree activation.
  await app.keyboard.press('enter');
  await app.press(row('Three'));
  expect(app.shows('id:opened:Four')).toBe(true);
  await app.press(row('Three'));
  await app.press(row('Four'));
  expect(app.shows('id:opened:Three')).toBe(true);
  expect(app.shows('id:dirty:0:Two')).toBe(true);
  await app.hover('id:activate:0:Three');
  await app.waitFor('id:close:0:Three');
  await app.press('id:close:0:Three');
  expect(app.shows('id:opened:Three')).toBe(false);
  expect(app.texts('id:active:0')).toEqual(['Four']);
  expect(app.accessibility(row('Four'))?.selected).toBe(true);
});

test('Space keeps a preview, but leaving the tree releases its activation keys', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  await app.press('id:open-recent:C:/Cards');
  await app.waitFor('id:project-tree');
  const row = (name: string) => 'id:tree-row:C:/Cards/cards/' + name + '.ocdocument >> role:treeitem';
  await app.press(row('Three'));
  await app.press('id:activate:0:Two');
  expect(app.texts('id:active:0')).toEqual(['Two']);
  await app.keyboard.press('Enter');
  expect(app.texts('id:active:0')).toEqual(['Two']);
  await app.press(row('Four'));
  expect(app.shows('id:opened:Three')).toBe(false);
  await app.keyboard.press('Space');
  await app.press(row('Three'));
  expect(app.shows('id:opened:Four')).toBe(true);
  expect(app.texts('id:active:0')).toEqual(['Three']);
});

test('Workbench lists share height; search expands only its own list and retracts when cleared', async () => {
  const app = await open('./ShellTestApp.tsx', { ...desktop, host: { params: { sidebarLayout: 'default' } } });
  await app.press('id:open-recent:C:/Cards');
  await app.waitFor('id:project-tree');
  const opened = app.layout('list-opened-editors')!;
  expect(opened.y).toBe(app.layout('new-open-card')!.y + 28 + 6);
  // 800 - 40 title - 16 sidebar inset - 28 create - 12 list inset - 8 gaps = 696.
  expect(opened.height).toBe(232);
  expect(app.layout('list-project-management')!.height).toBe(opened.height);
  expect(app.layout('list-project-files')!.height).toBe(opened.height);
  expect(app.shows('id:explorer-filter')).toBe(false);
  expect(app.shows('id:opened-filter')).toBe(false);
  await app.press('id:section-project-files');
  expect(app.shows('id:project-tree')).toBe(false);
  await app.press('id:explorer-filter-open');
  await app.waitFor('id:explorer-filter');
  await app.type('explorer-filter', 'Three');
  expect(app.shows('id:tree-row:C:/Cards/cards/Three.ocdocument')).toBe(true);
  expect(app.shows('id:tree-row:C:/Cards/cards/Two.ocdocument')).toBe(false);
  await app.press('id:section-project-management');
  expect(app.shows('id:project-management-tree')).toBe(false);
  expect(app.value('explorer-filter')).toBe('Three');
  expect(app.shows('id:tree-row:C:/Cards/cards/Two.ocdocument')).toBe(false);
  await app.press('id:opened-filter-open');
  await app.waitFor('id:opened-filter');
  await app.type('opened-filter', 'One');
  expect(app.shows('id:activate:0:One')).toBe(true);
  expect(app.shows('id:activate:0:Two')).toBe(false);
  expect(app.value('explorer-filter')).toBe('Three');
  await app.clear('opened-filter');
  await app.press('id:activate:0:Two');
  expect(app.shows('id:opened-filter-open')).toBe(true);
  expect(app.shows('id:tree-row:C:/Cards/cards/Three.ocdocument')).toBe(true);
});

test('Stored weights divide only the height beyond the minimum and skip collapsed lists', async () => {
  const app = await open('./ShellTestApp.tsx', { ...desktop, height: 804, host: { params: { sidebarLayout: 'weighted' } } });
  await app.press('id:open-recent:C:/Cards');
  await app.waitFor('id:project-tree');
  const height = (id: string) => app.layout('list-' + id)!.height;
  expect(height('project-management')).toBe(28);
  expect(height('opened-editors')).toBe(416);
  expect(height('project-files')).toBe(256);
  expect(app.shows('id:project-management-tree')).toBe(false);
  await app.press('id:section-project-management');
  expect(height('project-management')).toBeCloseTo(199, 0);
  expect(height('opened-editors')).toBe(302);
  expect(height('project-files')).toBeCloseTo(199, 0);
});

test('No project offers the picker and only the opened editors list', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  expect(app.shows('id:rail-collaboration')).toBe(false);
  expect(app.shows('id:rail-export')).toBe(false);
  await app.press('id:rail-workbench');
  expect(app.shows('id:opened-editors')).toBe(true);
  expect(app.shows('id:section-project-management')).toBe(false);
  expect(app.shows('id:section-project-files')).toBe(false);
  expect(app.shows('id:tab-bar:0')).toBe(false);
  await app.press('id:open-project');
  await app.waitFor('id:project-tree');
  expect(app.shows('id:rail-collaboration')).toBe(true);
  expect(app.shows('id:rail-export')).toBe(true);
  expect(app.shows('id:new-open-card')).toBe(true);
});

test('Keyboard and dirty close guard do not discard changes on cancel', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  await app.keyboard.press('ctrl+o');
  expect(app.shows('id:workbench')).toBe(false);
  await app.press('id:welcome-open');
  await app.waitFor('id:workbench');
  await app.press('id:close:0:Two');
  await app.waitFor('id:cancel-close');
  await app.press('id:cancel-close');
  expect(app.shows('id:dirty:0:Two')).toBe(true);
  await app.keyboard.press('ctrl+s');
  expect(app.shows('id:dirty:0:Two')).toBe(false);
  await app.keyboard.press('ctrl+w');
  await app.waitFor('id:active:0');
  expect(app.texts('id:active:0')).toEqual(['One']);
});

test('Settings reset reloads only the tree, leaves dirty editors intact and preserves close cancellation', async () => {
  const app = await open('./ShellTestApp.tsx', { ...desktop, host: { params: { testReset: true } } });
  const reset = 'role:button[Reset this project’s interface state]';
  await app.press('id:rail-settings');
  expect(app.accessibility('role:button[Clear cache]')?.disabled).toBe(false);
  await app.press('id:settings-tab-workspace');
  expect(app.accessibility(reset)?.disabled).toBe(true);
  await app.press('id:rail-welcome');
  await app.press('id:open-recent:C:/Cards');
  await app.waitFor('id:workbench');
  expect(app.texts('id:reset-result')).toEqual(['0:cards,cards/art']);
  await app.press('id:rail-settings');
  expect(app.accessibility('role:button[Clear cache]')?.disabled).toBe(true);
  await app.press('id:settings-tab-versionControl');
  expect(app.accessibility('role:button[Adapt the open project to this version]')?.disabled).toBe(true);
  await app.press('id:settings-tab-workspace');
  expect(app.accessibility(reset)?.disabled).toBe(false);
  await app.press(reset);
  expect(app.texts('id:reset-result')).toEqual(['1:']);
  expect(app.shows('id:settings-page')).toBe(true);
  expect(app.shows('id:review-changes')).toBe(false);
  await app.press('id:rail-workbench');
  await app.waitFor('id:dirty:0:Two');
  await app.press('id:close:0:Two');
  await app.waitFor('id:cancel-close');
  await app.press('id:cancel-close');
  expect(app.shows('id:dirty:0:Two')).toBe(true);
});

test('project actions require both an open project and the corresponding host handler', async () => {
  const app = await open('./ShellTestApp.tsx', { ...desktop, host: { params: { adaptOnly: true } } });
  const adapt = 'role:button[Adapt the open project to this version]';
  await app.press('id:rail-settings');
  await app.press('id:settings-tab-versionControl');
  expect(app.accessibility(adapt)?.disabled).toBe(true);
  await app.press('id:rail-welcome');
  await app.press('id:open-recent:C:/Cards');
  await app.waitFor('id:workbench');
  await app.press('id:rail-settings');
  await app.press('id:settings-tab-workspace');
  expect(app.accessibility('role:button[Reset this project’s interface state]')?.disabled).toBe(true);
  await app.press('id:settings-tab-versionControl');
  expect(app.accessibility(adapt)?.disabled).toBe(false);
  await app.press(adapt);
  expect(app.texts('id:adapt-result')).toEqual(['C:/Cards']);
});

test('reset supersedes pending expansion writes without changing other workspace data or projects', async () => {
  const writes: string[][] = [];
  const store = createAppStateStore({
    load: async () => ({}),
    save: async state => { writes.push(state.projects.workspaces['C:/Cards']?.expandedDirectories ?? []); },
  });
  await store.initialize();
  let reads = 0;
  const shell = createShellController({ store, bridge: { settings: { onResetProjectWorkspace() { reads++; } } } });
  await shell.resetProjectWorkspace();
  expect(reads).toBe(0);
  store.openProject('C:/Other');
  store.updateWorkspace(ws => ({ ...ws, expandedDirectories: ['other'] }));
  const other = store.workspace();
  store.openProject('C:/Cards');
  store.tabs({ kind: 'open', tab: { id: 'a', title: 'A', editorId: 'monaco', path: 'a.txt', pinned: true } });
  store.tabs({ kind: 'split', direction: 'horizontal', id: 'a' });
  store.updateWorkspace(ws => ({
    ...ws, expandedDirectories: ['deck'], ratio: 0.35, projectProfile: { collapsedSections: ['title'] },
    sidebar: { collapsedLists: ['project-management'], listWeights: { 'opened-editors': 2 } },
  }));
  const before = store.workspace();
  await Promise.all([shell.resetProjectWorkspace(), shell.resetProjectWorkspace()]);
  expect(reads).toBe(1);
  expect(writes.slice(-2)).toEqual([['deck'], []]);
  expect(store.workspace()).toEqual({ ...before, expandedDirectories: [] });
  expect(store.state().projects.workspaces['C:/Other']).toEqual(other);
  shell.dispose();
});

test('reset reports a failed directory read and still saves the collapsed state', async () => {
  const store = createAppStateStore();
  store.openProject('C:/Cards');
  store.updateWorkspace(ws => ({ ...ws, expandedDirectories: ['deck'] }));
  const shell = createShellController({ store, bridge: { settings: {
    onResetProjectWorkspace() { throw new Error('read failed'); },
  } } });
  await shell.resetProjectWorkspace();
  expect(shell.error()).toBe('read failed');
  expect(store.workspace().expandedDirectories).toEqual([]);
  expect(shell.busy()).toBe(false);
  shell.dispose();
});

test('titlebar progress uses finite positive task weights and clamps overshoot', () => {
  expect(taskProgress([{ key: 'a', title: '', progress: -1 }, { key: 'b', title: '', progress: 2, weight: 3 }])).toBe(0.75);
});

test('dropping an additional file preserves dirty sessions and does not request a project switch', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  await app.press('id:open-recent:C:/Cards');
  await app.dropFiles('id:workbench', ['file:///C:/Cards/More.ocdocument']);
  expect(app.texts('id:active:0')).toEqual(['More.ocdocument']);
  expect(app.shows('id:review-changes')).toBe(false);
  expect(app.shows('id:dirty:0:Two')).toBe(true);
});

test('Shell commits the three seed overrides and transition speed from Settings', async () => {
  const app = await open('./ShellTestApp.tsx', { ...desktop, height: 1900 });
  await app.press('id:rail-settings');
  await app.waitFor('id:settings-page');
  expect(app.shows('role:dialog[Settings]')).toBe(false);
  expect(app.shows('id:rail-welcome')).toBe(true);
  await app.press('Appearance');
  await app.waitFor('id:settings-preview-seven-clubs');
  expect(app.shows('id:settings-theme-dark')).toBe(true);
  expect(app.shows('id:settings-theme-light')).toBe(true);
  for (const [label, hex] of [['Theme color', '#3D79E6'], ['Background', '#151621'], ['Foreground', '#D6D8EA']] as const) {
    const field = 'Dark theme: ' + label;
    await app.clear(field);
    await app.type(field, hex);
    await app.submit(field);
  }
  await app.press('2x');
  await app.keyboard.press('escape');
  await app.waitFor('id:rail-settings');
  expect(app.texts('applied-settings')).toEqual(['#3D79E6/#151621/#D6D8EA/2x']);
});

test('Explorer only forwards recognized workspace actions and resolves expansion under the project', () => {
  expect(explorerAction('project-entry-rename')).toBe('rename');
  expect(explorerAction('project-entry-open-external')).toBe('open-external');
  expect(explorerAction('project-entry-confirm-delete')).toBe('trash');
  expect(explorerAction('project-entry-reveal')).toBe('reveal');
  expect(explorerAction('unsupported')).toBe(undefined);
  expect(expandedDirectories('C:/Cards', ['folder'])).toEqual(['C:/Cards/folder']);
});

test('mixed external batches continue after a failure; update and inspector commands still dispatch', async () => {
  const store = createAppStateStore();
  const calls: string[][] = [];
  let checks = 0;
  const shell = createShellController({ store, bridge: {
    settings: { onCheckUpdates() { checks++; } },
    openExternal(uris) {
      calls.push([...uris]);
      if (uris[0] === 'bad') throw new Error('missing project');
      return { project: { path: uris[0]! } };
    },
  } });
  await shell.external(['C:/First', 'bad', 'C:/Last']);
  expect(calls).toEqual([['C:/First'], ['bad'], ['C:/Last']]);
  expect(store.project()).toBe('C:/Last');
  shell.command('updates');
  expect(checks).toBe(1);
  const before = shell.layout().inspectorCollapsed;
  shell.command('inspector');
  expect(shell.layout().inspectorCollapsed).toBe(!before);
  shell.dispose();
});

test('platform sizing and context-aware menu actions', () => {
  expect(windowSizes('macos').minimum).toEqual({ width: 1280, height: 720 });
  expect(windowSizes('windows').initial).toEqual({ width: 1440, height: 720 });
  expect(windowSizes('linux').minimum).toEqual({ width: 960, height: 600 });
  const shell = createShellController({ bridge: { feedbackUnreadCount: () => 3, settings: { downloadingUpdate: true } } });
  const groups = menuGroups(shell);
  const view = actionChildren(groups.find(group => group.key === 'view')!);
  expect(view.filter(item => item.type !== 'divider').map(item => item.key)).toEqual(['sidebar', 'bottom', 'fullscreen']);
  const help = groups.find(group => group.key === 'help')!;
  expect(help.badge).toBe(3);
  const update = actionChildren(help).find(item => item.key === 'updates');
  expect(update?.type !== 'divider' && update?.disabled).toBe(true);
  shell.dispose();
});

test('startup notes are acknowledged on close and export owns the profile sidebar', async () => {
  const app = await open('./ShellTestApp.tsx', { ...desktop, host: { params: { unseen: true } } });
  await app.waitFor('id:release-notes-dialog');
  await app.keyboard.press('escape');
  expect(app.texts('id:release-seen')).toEqual(['0.5.0']);
  await app.press('id:open-recent:C:/Cards');
  await app.press('id:rail-export');
  await app.waitFor('id:profile-manager');
  expect(app.texts('id:export-page')).toEqual(['Profiles']);
  expect(app.shows('id:rail-settings')).toBe(true);
  expect(app.shows('id:shell-sidebar')).toBe(false);
});

test('appearance preview shrinks with the full-page scroll and remains pinned', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  await app.press('id:rail-settings');
  await app.press('id:settings-tab-appearance');
  const preview = 'id:settings-mock-window';
  const start = app.layout(preview)!;
  expect(start.height).toBe(360);
  await app.scroll('id:settings-scroll', 280);
  expect(app.layout(preview)?.height).toBe(240);
  expect(app.layout(preview)?.y).toBe(start.y);
});
