import { expect, open, test } from 'nsh/test';
import { taskProgress } from './ShellTitleBar';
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
  expect(app.shows('id:welcome-covers')).toBe(false);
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
  await app.press('id:toggle-inspector');
  expect(app.shows('id:inspector')).toBe(true);
});

test('Keyboard and dirty close guard do not discard changes on cancel', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  await app.keyboard.press('ctrl+o');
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
  await app.waitFor('role:dialog[Settings]');
  await app.press('Appearance');
  for (const [label, hex] of [['Theme color', '#3D79E6'], ['Background', '#151621'], ['Foreground', '#D6D8EA']] as const) {
    await app.clear(label);
    await app.type(label, hex);
    await app.submit(label);
  }
  await app.press('2x');
  await app.keyboard.press('escape');
  await app.waitFor('id:rail-settings');
  expect(app.texts('applied-settings')).toEqual(['#3D79E6/#151621/#D6D8EA/2x']);
});
