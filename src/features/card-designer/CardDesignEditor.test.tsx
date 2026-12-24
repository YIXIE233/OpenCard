import { expect, open, test } from 'nsh/test';
import { availableParents, layerDropRule } from './layerModel';

const start = () => open('./DesignerTestApp.tsx', { platform: 'windows', width: 1330, height: 820 });

test('designer layout, face switching, stage controls and table drawer', async () => {
  const app = await start();
  for (const name of ['header', 'left', 'stage', 'right', 'toolbar']) expect(app.shows('cde-' + name)).toBe(true);
  for (const name of ['dot-grid', 'preview-panel', 'structure-panel', 'preview-viewport']) expect(app.shows('cde-' + name)).toBe(true);
  await app.press('cde-flip');
  expect(app.texts('stage-current')).toEqual(['back:1:checker']);
  await app.press('cde-zoom-in');
  await app.press('cde-background');
  expect(app.texts('stage-current')).toEqual(['back:1.25:checker']);
  expect(app.texts('stage-preview')).toEqual(['white']);
  await app.press('cde-snap');
  expect(app.texts('flags')).toEqual(['false']);
  expect(app.shows('cde-grid')).toBe(false);
  expect(app.shows('cde-slots')).toBe(false);
  await app.press('cde-table');
  await app.waitFor('transposed-grid');
  expect(app.shows('cde-left')).toBe(false);
  expect(app.shows('cde-right')).toBe(false);
  expect(app.shows('cde-stage-table-preview')).toBe(true);
  expect(app.shows('cde-table-preview-info')).toBe(true);
  expect(app.texts('cde-table-preview-info')).toEqual(['Moon']);
  await app.press('cde-grid-export');
  expect(app.texts('last')).toEqual(['exportWorkbook']);
  await app.press('cde-grid-import');
  expect(app.texts('last')).toEqual(['workbook']);
  await app.press('cde-table');
  expect(app.shows('cde-drawer')).toBe(false);
});

test('viewport toolbar follows the original actions, commits once on Enter and cancels on Escape', async () => {
  const app = await start();
  const label = (action: string) => app.accessibility('id:cde-' + action)?.label;
  const zoom = 'id:cde-zoom';
  expect(['zoom-out', 'zoom', 'fit', 'zoom-in', 'snap', 'flip'].map(label)).toEqual([
    '缩小 Ctrl + -', '缩放比例', '适应窗口 Ctrl + 0', '放大 Ctrl + +', '关闭自动吸附 S', '切换到背面 B',
  ]);
  await app.clear(zoom);
  await app.type(zoom, '2');
  expect(app.value(zoom)).toBe('2');
  expect(app.texts('stage-current')).toEqual(['front:1:checker']);
  await app.keyboard.press('escape');
  expect(app.value(zoom)).toBe('100%');
  await app.clear(zoom);
  await app.type(zoom, '150%');
  await app.keyboard.press('Enter');
  expect(app.value(zoom)).toBe('150%');
  expect(app.texts('stage-current')).toEqual(['front:1.5:checker']);
  await app.press('cde-snap');
  expect(label('snap')).toBe('开启自动吸附 S');
  await app.press('cde-flip');
  expect(label('flip')).toBe('切换到正面 B');
});

test('preview cycles checker, white and black, names the next mode and survives a table round trip', async () => {
  const app = await start();
  const mode = () => app.texts('stage-preview');
  const label = () => app.accessibility('id:cde-background')?.label;
  const before = app.texts('last');
  expect(mode()).toEqual(['checker']);
  expect(label()).toBe('切换到纯白背景');
  await app.press('cde-background');
  expect(mode()).toEqual(['white']);
  expect(label()).toBe('切换到纯黑背景');
  await app.press('cde-background');
  expect(mode()).toEqual(['black']);
  expect(label()).toBe('切换到棋盘格背景');
  await app.press('cde-table');
  await app.waitFor('transposed-grid');
  await app.press('cde-table');
  expect(mode()).toEqual(['black']);
  await app.press('cde-background');
  expect(mode()).toEqual(['checker']);
  expect(app.texts('last')).toEqual(before);
});

test('designer exposes ordered inheritance edits, export exclusion and issue navigation', async () => {
  const app = await start();
  await app.press('cde-exclude');
  expect(app.texts('last')).toEqual(['excludeFromExport']);
  await app.press('id:cde-detach:a');
  expect(app.texts('last')).toEqual(['extends']);
  await app.press('cde-issues');
  await app.press('id:cde-issue:1');
  await app.waitFor('id:grid-reveal:b:title:text');
  expect(app.texts('last')).toEqual(['navigateIssue']);
});

test('table mode overlays the card on a full-height grid and previews the selected cell face', async () => {
  const app = await start();
  await app.press('cde-table');
  await app.waitFor('id:grid-row:face:back');
  const workspace = app.layout('cde-workspace')!;
  expect(app.layout('transposed-grid')?.height).toBe(workspace.height);
  expect(app.layout('cde-stage-table-preview')?.height).toBe(workspace.height);
  expect(app.layout('cde-stage-table-preview')?.y).toBe(workspace.y);
  expect(app.layout('cde-grid-import')!.x).toBeLessThan(app.layout('cde-grid-export')!.x);
  const load = app.layout('cde-grid-import')!, save = app.layout('cde-grid-export')!;
  expect(save.x - load.x - load.width).toBe(4);
  expect(app.layout('cde-table')!.x - save.x - save.width).toBe(4);
  expect(app.shows('grid-scrollbar-x')).toBe(false);
  expect(app.shows('grid-scrollbar-y')).toBe(false);
  expect(app.layout('grid-corner')?.height).toBe(32);
  for (const key of ['face:front', 'block:title', '5:titletext', 'face:back']) {
    expect(app.layout('id:grid-row:' + key)?.height).toBe(32);
  }
  expect(app.shows('id:grid-configure:face:front')).toBe(true);
  expect(app.shows('id:grid-configure:face:back')).toBe(false);
  expect(app.shows('id:grid-actions:__blueprint__')).toBe(true);
  expect(app.shows('id:grid-export-toggle:__blueprint__')).toBe(false);
  await app.press('id:grid-export-toggle:b');
  expect(app.texts('last')).toEqual(['excludeFromExport']);
  await app.press('id:grid-cell:__blueprint__:other:name');
  expect(app.texts('cde-table-preview-info')).toEqual(['Master']);
  expect(app.texts('stage-current')).toEqual(['back:1:checker']);
  await app.press('grid-cancel');
  expect(app.shows('id:grid-selected:__blueprint__:other:name')).toBe(true);
  await app.press('id:grid-column:b');
  expect(app.texts('cde-table-preview-info')).toEqual(['Master']);
  await app.press('id:grid-cell:b:title:text');
  expect(app.shows('id:grid-selected:__blueprint__:other:name')).toBe(false);
  expect(app.shows('id:grid-selected:b:title:text')).toBe(true);
  expect(app.texts('cde-table-preview-info')).toEqual(['Moon']);
  expect(app.texts('stage-current')).toEqual(['front:1:checker']);
  await app.press('grid-cancel');
  await app.press('id:grid-remove:block:title');
  expect(app.texts('last')).toEqual(['block-header:remove']);
  expect(app.enabled('cde-grid-export')).toBe(true);
  await app.press('id:grid-remove:block:other');
  expect(app.enabled('cde-grid-export')).toBe(false);
  expect(app.layout('id:grid-row:face:back')!.y).toBe(app.layout('grid-corner')!.y + 64);
  for (const face of ['front', 'back']) {
    expect(app.viewStyle('id:grid-row:face:' + face)?.backgroundColor).toBe(app.viewStyle('cde-header')?.backgroundColor);
  }
});

test('diff shows two read-only slots, side-by-side and a preset wipe', async () => {
  const app = await start();
  await app.press('Compare');
  await app.waitFor('cde-diff');
  expect(app.shows('stage-current')).toBe(false);
  expect(app.shows('cde-duplicate')).toBe(false);
  await app.press('cde-diff-mode');
  const half = app.layout('cde-before')!.width;
  expect(half).toBeGreaterThan(0);
  expect(Math.abs(half - app.layout('cde-after')!.width)).toBeLessThan(2);
  await app.press('Wipe left');
  expect(app.shows('cde-before')).toBe(false);
  expect(app.layout('cde-after')!.width).toBeGreaterThan(half);
});

test('ancestor picker excludes descendants, layer DnD rejects cycles and leaf drops', () => {
  const a = { id: 'a', name: 'Base', amount: 1 };
  const cards = [a, { ...a, id: 'b', extends: ['a'] }, { ...a, id: 'c', extends: ['b'] }, { ...a, id: 'd' }];
  expect(availableParents(cards, a).map(item => item.value)).toEqual(['d']);
  const rule = layerDropRule([
    { id: 'parent', label: 'Parent', type: 'simple-container-block' },
    { id: 'child', parentId: 'parent', label: 'Child', type: 'text-block' },
    { id: 'peer', label: 'Peer', type: 'shape-block' },
  ]);
  expect('denied' in rule({ keys: ['parent'], targetKey: 'child', position: 'before' })!).toBe(true);
  expect('denied' in rule({ keys: ['peer'], targetKey: 'child', position: 'inside' })!).toBe(true);
  expect('label' in rule({ keys: ['peer'], targetKey: 'parent', position: 'inside' })!).toBe(true);
});
