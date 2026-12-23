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
  await app.press('cde-grid-export');
  expect(app.texts('last')).toEqual(['exportWorkbook']);
  await app.press('cde-grid-import');
  expect(app.texts('last')).toEqual(['workbook']);
  await app.press('cde-table');
  expect(app.shows('cde-drawer')).toBe(false);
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
