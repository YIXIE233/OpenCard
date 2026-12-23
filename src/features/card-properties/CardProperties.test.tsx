import { expect, open, test } from 'nsh/test';
import { getLocale, setLocale } from '../../foundation/i18n';
import {
  applyBindingCandidate,
  filterBindingCandidates,
  findBindingContext,
} from './binding';
import {
  createDefaultValueForType,
  fieldTitle,
  getFieldDefinitions,
  optionTitle,
  parseAdditionalFieldDefinitions,
  validateAdditionalFieldKey,
} from './fieldDefinitions';

const APP = './CardPropertiesTestApp.tsx';

test('locale changes translate schema labels and enum previews without rewriting user data', () => {
  const previous = getLocale();
  try {
    setLocale('zh-CN');
    const width = getFieldDefinitions('text-block').find(field => field.key === 'width');
    expect(width?.title).toBe('宽度');
    expect(optionTitle('shape', 'rectangle')).toBe('矩形');
    expect(optionTitle('content', 'rectangle')).toBe('rectangle');
    expect(fieldTitle('customScore', 'My score')).toBe('My score');
    setLocale('en-US');
    expect(width?.title).toBe('Width');
    expect(optionTitle('shape', 'rectangle')).toBe('Rectangle');
    expect(width?.key).toBe('width');
  } finally {
    setLocale(previous);
  }
});

test('anchor 9-grid commits the picked cell', async () => {
  const app = await open(APP);
  await app.press('role:radio[Right Bottom]');
  expect(app.texts('states')[0]).toContain('anchor: rb');
});

test('flow direction commits top-to-bottom', async () => {
  const app = await open(APP);
  await app.press('role:radio[Top to Bottom]');
  expect(app.texts('states')[0]).toContain('flow: tb');
});

test('reset restores the inherited width', async () => {
  const app = await open(APP);
  expect(app.texts('states')[0]).toContain('width: 40%');
  await app.press('role:button[Reset Width]');
  expect(app.texts('states')[0]).toContain('width: 32%');
  expect(app.texts('states')[0]).toContain('widthOrigin: inherited');
  await app.press('id:source:width');
  expect(app.texts('source-result')).toEqual(['width:inherited']);
});

test('rich text slot save commits the edited content', async () => {
  const app = await open(APP);
  await app.press('Edit rich text Content');
  await app.waitFor('slot-open');
  await app.press('Slot Save');
  expect(app.texts('states')[0]).toContain('content: Saved text');
});

test('collapsing a category hides its fields', async () => {
  const app = await open(APP);
  expect(app.shows('role:radio[Right Bottom]')).toBe(true);
  await app.press('role:button[Collapse Transform]');
  expect(app.shows('role:radio[Right Bottom]')).toBe(false);
});

test('binding context, filter and apply round-trip', () => {
  const text = 'Hello {{na';
  const ctx = findBindingContext(text);
  expect(ctx?.expr).toBe('na');
  expect(findBindingContext('Hello {{name}} done')).toBeNull();
  const candidates = [
    { label: 'name', insert: 'name' },
    { label: 'title', insert: 'title' },
  ];
  expect(filterBindingCandidates(candidates, 'na').map((c) => c.label)).toEqual(['name']);
  expect(ctx ? applyBindingCandidate(text, ctx, candidates[0]) : '').toBe('Hello {{name}}');
});

test('additional field key and default value rules', () => {
  expect(validateAdditionalFieldKey('my_field')).toEqual({ ok: true });
  expect(validateAdditionalFieldKey('Width')).toEqual({ ok: false, error: 'duplicate' });
  expect(validateAdditionalFieldKey('1bad')).toEqual({ ok: false, error: 'invalid' });
  expect(createDefaultValueForType('anchorPosition')).toBe('cc');
  expect(createDefaultValueForType('flowDirection')).toBe('lr');
  expect(createDefaultValueForType('object[]')).toEqual([]);
  const fields = parseAdditionalFieldDefinitions({ type: 'image-block', additionalFieldDefinition: {
    rarity: { fieldType: 'string', options: ['rare'], categoryId: 'data' },
    Width: { title: 'Frame' }, children: { fieldType: 'number' }, broken: { fieldType: 'object' },
  } });
  expect(fields.map(field => field.key)).toEqual(['rarity', 'width']);
  const resolved = getFieldDefinitions('image-block', fields);
  expect(resolved.filter(field => field.key === 'width').map(field => field.title)).toEqual(['Frame']);
  expect(resolved.find(field => field.key === 'rarity')?.category).toBe('data');
});
