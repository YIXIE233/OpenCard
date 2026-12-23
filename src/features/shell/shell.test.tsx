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
  expect(app.layout('welcome-wordmark')?.width).toBe(99);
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
  await app.press('id:split:0');
  await app.waitFor('id:pane:1');
  expect(app.texts('id:active:1')).toEqual(['Two']);
  await app.press('id:close:1:Two');
  await app.waitFor('id:split:0');
  expect(app.shows('id:pane:1')).toBe(false);
  await app.press('id:toggle-sidebar');
  expect(app.shows('id:shell-sidebar')).toBe(false);
  await app.press('id:toggle-sidebar');
  expect(app.shows('id:project-tree')).toBe(true);
  await app.press('id:toggle-bottom');
  expect(app.shows('id:bottom-panel')).toBe(true);
  expect(app.shows('id:toggle-inspector')).toBe(false);
  expect(app.shows('id:project-management-tree')).toBe(true);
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
