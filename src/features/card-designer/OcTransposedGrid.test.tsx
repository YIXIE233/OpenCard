import { expect, open, test } from 'nsh/test';
import { BLUEPRINT_CARD_ID, columnMetrics, gridViewport, nearestOffset, rowMetrics, visibleColumns } from './gridModel';
import { columnCommands, columnMenu, rowMenu, schemaRows } from './gridMenus';

test('default grid widths, master restrictions and grouped/expanded choices retain command identities', () => {
  const master = { cardId: BLUEPRINT_CARD_ID, label: 'Master' };
  const slot = columnMetrics([master], 1.5).slots[0];
  expect(slot.left).toBe(232);
  expect(slot.width).toBe(260);
  expect(columnMenu(master).filter(c => !c.disabled).map(c => c.key)).toEqual(['duplicate']);
  const row = { kind: 'block-header', label: 'Body', blockId: 'b' } as const;
  const choices = [{ key: 'fontSize', label: 'Size', category: 'Font' }, { key: 'fontFamily', label: 'Family', category: 'Font' }];
  expect(rowMenu(row, choices).map(m => m.key)).toEqual(['category:Font', 'create', 'remove']);
  expect(rowMenu(row, choices, 'expanded').map(m => m.key)).toEqual(['choice:fontSize', 'choice:fontFamily', 'create', 'remove']);
});

test('a configured content row resolves from the block schema without injecting arbitrary fields', () => {
  const layers = [{ id: 'b', label: 'Body', type: 'text-block' }] as const;
  const rows = schemaRows([{ kind: 'field-row', label: 'Body', fieldKey: 'content', blockId: 'b', control: 'string' }], layers);
  expect(rows.length).toBe(1);
  expect(rows[0].kind === 'field-row' && rows[0].control).toBe('richText');
  expect(rows[0].kind === 'field-row' && !!rows[0].icon).toBe(true);
  const [block] = schemaRows([{ kind: 'block-header', blockId: 'b', label: 'Body' }], layers);
  expect(block.kind === 'block-header' && block.blockType).toBe('text-block');
  expect(schemaRows([], layers)).toEqual([]);
});

test('designer grid keeps the sticky corner, face selection and expanded row on the same prefix rulers', () => {
  const column = { cardId: 'a', label: 'A' };
  const metrics = columnMetrics([column], 1.5, 248);
  expect(metrics.slots[0].left).toBe(248);
  expect(metrics.tail).toBe(508);
  const field = { kind: 'field-row', blockId: 'b', fieldKey: 'name', control: 'string', label: 'Name', multiline: true } as const;
  const back = { kind: 'face-header', face: 'back', label: 'Back' } as const;
  const cell = { cardId: 'a', blockId: 'b', fieldKey: 'name' };
  const ruler = rowMetrics([back, field], cell, { normal: 32, expanded: 112 });
  expect(ruler.faceOf(cell)).toBe('back');
  expect(ruler.edges).toEqual([0, 32, 144]);
  expect(rowMenu(back, [{ key: 'b', label: 'B', active: true }])).toEqual([]);
  expect(columnMenu(column).map(item => item.key)).toEqual(['rename', 'duplicate', 'delete']);
  expect(columnCommands(column).map(item => item.key)).toEqual(['rename', 'duplicate', 'column-danger-divider', 'delete']);
  expect(columnCommands({ ...column, cardId: BLUEPRINT_CARD_ID }).map(item => item.key)).toEqual(['duplicate']);
});

const start = () => open('./GridTestApp.tsx', { platform: 'windows', width: 870, height: 490 });

test('overflow reserves only the needed gutters, including overflow induced by the opposite axis', () => {
  expect(gridViewport(600, 320, 600, 320, 8)).toEqual({ width: 600, height: 320, right: 0, bottom: 0 });
  expect(gridViewport(600, 320, 800, 96, 8)).toEqual({ width: 600, height: 312, right: 0, bottom: 8 });
  expect(gridViewport(600, 320, 450, 352, 8)).toEqual({ width: 592, height: 320, right: 8, bottom: 0 });
  for (const [w, h] of [[600, 321], [601, 320]]) {
    expect(gridViewport(600, 320, w, h, 8)).toEqual({ width: 592, height: 312, right: 8, bottom: 8 });
  }
});

test('grid tracks stay at the viewport edges while revealing a distant cell and editing', async () => {
  const app = await start();
  const grid = app.layout('transposed-grid')!;
  await app.waitFor('grid-scrollbar-x');
  await app.waitFor('grid-scrollbar-y');
  const check = () => {
    const x = app.layout('grid-scrollbar-x')!, y = app.layout('grid-scrollbar-y')!;
    expect(x.height).toBe(8);
    expect(y.width).toBe(8);
    expect(x.x + x.width).toBe(y.x);
    expect(y.y + y.height).toBe(x.y);
    expect(x.y + x.height).toBe(grid.y + grid.height);
    expect(y.x + y.width).toBe(grid.x + grid.width);
    expect(app.layout('grid-x')!.width).toBe(x.width);
  };
  check();
  await app.press('End');
  await app.waitFor('id:grid-reveal:c99:a:f199');
  check();
});

test('reveal preserves the current draft; selection outlives editing and can move to a readonly cell', async () => {
  const app = await start();
  await app.press('id:grid-cell:c1:a:f2');
  await app.clear('grid-input');
  await app.type('grid-input', 'Keep this');
  await app.press('Home');
  expect(app.texts('result').join('')).toBe('');
  await app.press('grid-commit');
  expect(app.texts('result')).toEqual(['write:c1:f2:Keep this']);
  await app.press('id:grid-cell:c3:a:f2');
  expect(app.shows('id:grid-selected:c3:a:f2')).toBe(true);
  expect(app.shows('grid-input')).toBe(false);
  expect(app.texts('result')).toEqual(['write:c1:f2:Keep this']);
});

test('DPR prefix ruler rounds cumulative widths, keeps just two guard columns and reveals nearest edge', () => {
  const columns = Array.from({ length: 100 }, (_, i) => ({ cardId: String(i), label: String(i), width: 100.25 }));
  const metrics = columnMetrics(columns, 1.5);
  expect(metrics.edges[100]).toBe(Math.round(10025 * 1.5) / 1.5);
  expect(visibleColumns(metrics, 1003, 474).map(slot => slot.column.cardId)).toEqual(['8', '9', '10', '11', '12', '13', '14']);
  expect(nearestOffset([0, 100, 200, 300], 2, 0, 200)).toBe(100);
});

test('grid virtualizes heterogeneous rows and columns, resets own data to inherited', async () => {
  const app = await start();
  expect(app.layout('id:grid-row:face:front')?.height).toBe(36);
  expect(app.layout('id:grid-row:block:a')?.height).toBe(28);
  expect(app.layout('id:grid-row:1:af2')?.height).toBe(30);
  expect(app.shows('id:grid-column:c99')).toBe(false);
  expect(app.shows('id:grid-cell:c2:a:f199')).toBe(false);
  expect(app.shows('id:grid-inherited:c1:a:f2')).toBe(true);
  expect(app.shows('id:grid-overridden:c2:a:f2')).toBe(true);
  expect(app.shows('id:grid-reset:c3:a:f2')).toBe(false);
  await app.press('id:grid-reset:c2:a:f2');
  expect(app.texts('result')).toEqual(['reset:c2:f2']);
  await app.waitFor('id:grid-inherited:c2:a:f2');
  expect(app.shows('id:grid-reset:c2:a:f2')).toBe(false);
});

test('grid leases one editor across rows; toggle and rich text use typed intents without duplicate workbook controls', async () => {
  const app = await start();
  await app.press('id:grid-cell:c1:a:f2');
  await app.clear('grid-input');
  await app.type('grid-input', 'Changed');
  await app.press('id:grid-cell:c2:a:f3');
  expect(app.texts('result')).toEqual(['write:c1:f2:Changed']);
  await app.press('grid-cancel');
  expect(app.shows('grid-input')).toBe(false);
  await app.press('id:grid-cell:c1:a:f4');
  expect(app.texts('result')).toEqual(['write:c1:f4:false']);
  await app.press('id:grid-cell:c2:a:f6');
  expect(app.texts('result')).toEqual(['richText:c2:f6']);
  expect(app.shows('grid-export')).toBe(false);
  expect(app.shows('grid-import')).toBe(false);
});

test('re-entering an inherited value is an explicit override, untouched values are not', async () => {
  const app = await start();
  await app.press('id:grid-cell:c1:a:f2');
  await app.press('grid-commit');
  expect(app.shows('grid-editor')).toBe(false);
  expect(app.texts('result').join('')).toBe('');
  await app.press('id:grid-cell:c1:a:f2');
  await app.clear('grid-input');
  await app.type('grid-input', 'f2');
  await app.press('grid-commit');
  expect(app.texts('result')).toEqual(['write:c1:f2:f2']);
  await app.press('id:grid-cell:c1:a:f5');
  expect(app.shows('grid-color')).toBe(true);
  await app.press('grid-cancel');
  expect(app.shows('grid-color')).toBe(false);
});

test('a multiline lease survives row recycling and commits to the original address', async () => {
  const app = await start();
  await app.press('id:grid-cell:c1:a:f7');
  expect(app.layout('id:grid-row:1:af7')?.height).toBe(84);
  await app.clear('grid-input');
  await app.type('grid-input', 'Draft');
  await app.scroll('id:grid-y', 1600);
  await app.wait(260);
  expect(app.shows('id:grid-cell:c1:a:f7')).toBe(false);
  await app.press('grid-commit');
  expect(app.texts('result')).toEqual(['write:c1:f7:Draft']);
});

test('revealCell reaches the opposite virtual corner and 1600 ms flash follows identity, not recycled row', async () => {
  const app = await start();
  await app.press('Missing');
  expect(app.texts('result')).toEqual(['false']);
  await app.press('End');
  await app.waitFor('id:grid-reveal:c99:a:f199');
  expect(app.layout('id:grid-column:c99')?.x).toBe(app.layout('id:grid-inherited:c99:a:f199')?.x);
  expect(app.layout('grid-corner')?.x).toBe(app.layout('id:grid-frozen:1:af199')?.x);
  await app.press('Home');
  await app.waitFor('id:grid-reveal:c1:a:f2');
  expect(app.shows('id:grid-reveal:c99:a:f199')).toBe(false);
  await app.wait(1650);
  expect(app.shows('id:grid-reveal:c1:a:f2')).toBe(false);
  expect(app.shows('id:grid-selected:c1:a:f2')).toBe(true);
});
