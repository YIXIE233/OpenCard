import { expect, open, test } from 'nsh/test';
import {
  formatUnicodeRanges, moveCompositionMember, normalizeUnicodeRanges,
  parseUnicodeRanges, rangesFromCharacters, slotFallbackSource,
  validateCompositionDraft, validateFontFamilyDraft,
} from './ProjectFontRegistryModel';

const start = () => open('./ProjectFontRegistryTestApp.tsx',
  { platform: 'windows', width: 980, height: 720 });

test('font unicode ranges parse, merge and split surrogates', () => {
  const parsed = parseUnicodeRanges('U+0041-005A, U+0042, u+00e9');
  expect(parsed.ok).toBe(false);
  const good = parseUnicodeRanges('U+0041-005A, U+0042, U+00E9');
  expect(good).toEqual({ ok: true, ranges: [{ start: 0x41, end: 0x5a }, { start: 0xe9, end: 0xe9 }] });
  expect(normalizeUnicodeRanges([{ start: 0xd700, end: 0xe000 }]))
    .toEqual([{ start: 0xd700, end: 0xd7ff }, { start: 0xe000, end: 0xe000 }]);
  expect(normalizeUnicodeRanges([{ start: 9, end: 3 }])).toBe(null);
  expect(formatUnicodeRanges([{ start: 0x4e00, end: 0x9fff }])).toBe('U+4E00-9FFF');
  expect(rangesFromCharacters('bAa')).toEqual([
    { start: 0x41, end: 0x41 }, { start: 0x61, end: 0x62 }]);
});

test('font slot fallback picks nearest weight, then other style', () => {
  const slots = { 'bold.italic': 'bold-italic.ttf' };
  expect(slotFallbackSource(slots, 'light.italic')).toBe('bold-italic.ttf');
  expect(slotFallbackSource(slots, 'normal.upright')).toBe('bold-italic.ttf');
  expect(slotFallbackSource({}, 'normal.upright')).toBe('');
});

test('font draft validation mirrors key, name, slot and member rules', () => {
  expect(validateFontFamilyDraft({ key: 'Bad Key', name: 'X',
    slots: { 'normal.upright': 'a.ttf' } }, [])).toBe('Invalid key');
  expect(validateFontFamilyDraft({ key: 'demo', name: 'X',
    slots: { 'normal.upright': 'a.ttf' } }, ['DEMO'])).toBe('Key already exists');
  expect(validateFontFamilyDraft({ key: 'demo', name: 'X', slots: {} }, [])).not.toBe('');
  expect(validateCompositionDraft({ key: 'duo', name: '', members: [{ fontKey: 'demo' }] },
    [])).toBe('Name is required');
  expect(moveCompositionMember(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
});

test('font registry workbench selects entries and shows specimen/inspector', async () => {
  const app = await start();
  await app.waitFor('Specimen demo');
  expect(app.shows('Inspector demo')).toBe(true);
  expect(app.shows('role:button[Remove Demo]')).toBe(false);
  expect(app.enabled('role:button[Remove Duo]')).toBe(true);
  await app.press('role:button[Alt]');
  await app.waitFor('Specimen alt');
  await app.press('role:button[Duo]');
  await app.waitFor('Specimen duo');
});

test('font registration assigns picked files to slots and submits a request', async () => {
  const app = await start();
  await app.press('role:button[Add font]');
  await app.waitFor('Import font files');
  await app.press('role:button[Import font files]');
  await app.waitFor('2 files selected');
  await app.press('role:button[Register]');
  await app.waitFor('text:intent:submit-registration:demo-regular');
});

test('cancelling after a font pick discards the draft without a registration intent', async () => {
  const app = await start();
  await app.press('role:button[Add font]');
  await app.waitFor('Import font files');
  await app.press('role:button[Import font files]');
  await app.waitFor('2 files selected');
  await app.press('role:button[Cancel]');
  await app.waitFor('text:intent:register-family');
  await app.press('role:button[Add font]');
  await app.waitFor('Import font files');
  expect(app.shows('2 files selected')).toBe(false);
});

test('font composition adds members, reorders them and submits in order', async () => {
  const app = await start();
  await app.press('role:button[Add set]');
  await app.waitFor('role:dialog[Add font set]');
  await app.type('Composition name', 'My Set');
  await app.press('role:combobox[Search members]');
  await app.press('role:option[Demo]');
  await app.press('role:button[Add member]');
  await app.press('role:combobox[Search members]');
  await app.press('role:option[Alt]');
  await app.press('role:button[Add member]');
  await app.press('role:button[Move up alt]');
  await app.press('role:button[Save]');
  await app.waitFor('text:intent:submit-composition:my-set:alt,demo');
});
