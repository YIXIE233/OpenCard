import { expect, open, test } from 'nsh/test';
import { CARD_DIMENSION_PRESETS, findMatchingPreset } from './cardDimensionPresets';
import {
  countCombinations,
  listCombinations,
  splitCombinationNames,
  validateAdditionalFieldDefinition,
  validateAdditionalFieldKey,
} from './ports';

const start = () =>
  open('./DesignerDialogsTestApp.tsx', { platform: 'windows', width: 900, height: 720 });

test('card dimension presets carry the seven exact sizes', () => {
  expect(CARD_DIMENSION_PRESETS.length).toBe(7);
  expect(CARD_DIMENSION_PRESETS.map((preset) => preset.id)).toEqual([
    'standard-poker',
    'bridge',
    'mini-european',
    'mini-american',
    'tarot',
    'square',
    'sheet-a4',
  ]);
  expect(findMatchingPreset(63, 88)?.id).toBe('standard-poker');
  expect(findMatchingPreset(63.05, 87.95)?.id).toBe('standard-poker');
  expect(findMatchingPreset(1, 2)).toBeNull();
});

test('combination helpers count, list and split names', () => {
  expect(countCombinations([[], []])).toBe(0);
  expect(countCombinations([['a'], []])).toBe(0);
  expect(countCombinations([['a', 'b'], ['c']])).toBe(2);
  expect(countCombinations([['a', 'b'], ['c', 'd'], ['e']])).toBe(4);
  const items = listCombinations([
    { id: 'a', name: 'A' },
    { id: 'b', name: 'B' },
    { id: 'c', name: 'C', extends: ['a', 'b'] },
  ], [['a'], ['b']]);
  expect(items).toEqual([{ ids: ['a', 'b'], name: 'A B', exists: true }]);
  expect(splitCombinationNames('一、二，三,四')).toEqual(['一', '二', '三', '四']);
  expect(splitCombinationNames('a，a,b')).toEqual(['a', 'b']);
  expect(listCombinations([], [Array(1000).fill('a'), ['b', 'c']])).toEqual([]);
});

test('additional field key and definition validation', () => {
  expect(validateAdditionalFieldKey('', ['id'])).toBe('required');
  expect(validateAdditionalFieldKey('1abc', [])).toBe('invalid');
  expect(validateAdditionalFieldKey('points_1', [])).toBeNull();
  expect(validateAdditionalFieldKey('ID', ['id'])).toBe('duplicate');
  expect(validateAdditionalFieldKey('Width')).toBe('duplicate');
  expect(validateAdditionalFieldDefinition({ fieldType: 'object' })).toBe('unsupportedType');
  expect(validateAdditionalFieldDefinition({
    fieldType: 'string', minLength: 5, maxLength: 2,
  })).toBe('lengthRange');
  expect(validateAdditionalFieldDefinition({
    fieldType: 'number', step: 0,
  })).toBe('invalidStep');
  expect(validateAdditionalFieldDefinition({
    fieldType: 'string', presentation: 'select',
  })).toBe('presentationWithoutOptions');
  expect(validateAdditionalFieldDefinition({
    fieldType: 'string', minLength: 1, maxLength: 3,
  })).toBeNull();
});

test('combination dialog selects across columns and submits', async () => {
  const app = await start();
  await app.press('Open combination');
  await app.waitFor('生成组合');
  expect(app.shows('Alpha')).toBe(true);
  await app.press('role:checkbox[Beta（列 2）]');
  await app.press('role:checkbox[Gamma（列 2）]');
  await app.waitFor('已有');
  await app.press('生成 1 张');
  expect(JSON.parse(app.texts('last')[0])).toEqual({
    columns: [[{ id: 'a', name: 'Alpha' }], [{ id: 'b', name: 'Beta' }, { id: 'c', name: 'Gamma' }]],
    excludeFromExport: true,
  });
  expect(app.shows('生成组合')).toBe(false);
});

test('workbook import dialog confirms the reviewed changes', async () => {
  const app = await start();
  await app.press('Open workbook');
  await app.waitFor('将新增的卡牌');
  expect(app.shows('新卡')).toBe(true);
  expect(app.shows('旧块 → 新块')).toBe(true);
  await app.press('确认导入');
  expect(app.texts('last')).toEqual(['confirmed']);
});

test('custom block dialog exports only the selected fields', async () => {
  const app = await start();
  await app.press('Open custom block');
  await app.waitFor('导出自定义块');
  await app.press('Beta (beta)');
  await app.press('导出');
  expect(app.texts('last')).toEqual(['alpha']);
});

test('additional field dialog creates a field by key', async () => {
  const app = await start();
  await app.press('Open additional');
  await app.waitFor('添加自定义属性');
  await app.type('属性 Key', 'points');
  await app.press('创建');
  expect(app.texts('last')).toEqual(['points:string']);
});

test('dimension picker applies the chosen preset', async () => {
  const app = await start();
  await app.press('Open dimensions');
  await app.waitFor('标准扑克 (TCG) · 63×88 mm');
  await app.press('塔罗牌 · 70×120 mm');
  await app.press('应用尺寸');
  expect(app.texts('last')).toEqual(['70x120:tarot']);
});

test('escape closes the active dialog', async () => {
  const app = await start();
  await app.press('Open combination');
  await app.waitFor('生成组合');
  await app.keyboard.press('escape');
  await app.waitFor('Open combination');
  expect(app.shows('role:dialog[生成组合]')).toBe(false);
});
