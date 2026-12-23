import { expect, open, test } from 'nsh/test';
import {
  buildDictionaryProjection, canUseDictionaryRecordKey, dictionaryCellEditIntent,
  filterDictionaryRows, resolveDictionaryCell,
} from './DictionaryModel';
import type { DictionarySource } from './DictionaryModel';

const fixture: DictionarySource = {
  active: 'fr',
  base: { greeting: 'Hello', farewell: 'Bye' },
  languages: { fr: { greeting: 'Bonjour' }, de: {} },
};

test('inherited language cells fall back to the base value', () => {
  const projection = buildDictionaryProjection(fixture, 'r1');
  // fr.farewell has no override: it shows the base text as inherited.
  const farewell = resolveDictionaryCell(projection, 'farewell', 'fr')!;
  expect(farewell.value).toBe('Bye');
  expect(farewell.inherited).toBe(true);
  expect(farewell.overridden).toBe(false);
  const greeting = resolveDictionaryCell(projection, 'greeting', 'fr')!;
  expect(greeting.value).toBe('Bonjour');
  expect(greeting.overridden).toBe(true);
  expect(projection.activeLanguage).toBe('fr');
});

test('clearing a language cell is a clear-override intent; editing inherited is set-cell', () => {
  const projection = buildDictionaryProjection(fixture, 'r1');
  const frColumn = projection.columns.find((c) => c.key === 'fr')!;
  const baseColumn = projection.columns.find((c) => c.key === '$base')!;
  expect(dictionaryCellEditIntent(frColumn, 'greeting', '')).toEqual({
    type: 'clear-override', language: 'fr', recordKey: 'greeting',
  });
  expect(dictionaryCellEditIntent(frColumn, 'farewell', 'Au revoir')).toEqual({
    type: 'set-cell', columnKey: 'fr', recordKey: 'farewell', value: 'Au revoir',
  });
  // Clearing the base writes an explicit empty value instead of inheriting.
  expect(dictionaryCellEditIntent(baseColumn, 'greeting', '')).toEqual({
    type: 'set-cell', columnKey: '$base', recordKey: 'greeting', value: '',
  });
});

test('record keys reject leading digits and case-insensitive duplicates', () => {
  expect(canUseDictionaryRecordKey(['greeting'], 'farewell')).toBe(true);
  expect(canUseDictionaryRecordKey(['greeting'], '1bad')).toBe(false);
  expect(canUseDictionaryRecordKey(['greeting'], 'GREETING')).toBe(false);
  expect(canUseDictionaryRecordKey(['greeting'], 'greeting', 'greeting')).toBe(true);
});

test('search filters rows by key and cell values', () => {
  const projection = buildDictionaryProjection(fixture, 'r1');
  expect(filterDictionaryRows(projection.rows, 'bye').map((r) => r.key)).toEqual(['farewell']);
  expect(filterDictionaryRows(projection.rows, 'BONJOUR').map((r) => r.key)).toEqual(['greeting']);
  expect(filterDictionaryRows(projection.rows, '')).toHaveLength(2);
});

test('add and activate another language, then request workbook export', async () => {
  const app = await open('./DictionaryEditorTestApp.tsx', { platform: 'windows', width: 1380, height: 640 });
  await app.press('Add language');
  await app.type('New language key', 'es');
  await app.press('Create language');
  await app.press('Use es as active language');
  await app.waitFor('Active: es');
  await app.press('Export workbook');
  expect(app.texts('last-intent')[0]).toContain('"type":"export-workbook"');
});

test('dictionary editor adds records, filters, overrides, clears and imports', async () => {
  const app = await open('./DictionaryEditorTestApp.tsx', { platform: 'windows', width: 1000, height: 640 });
  await app.waitFor('Bonjour');
  await app.waitFor('Bye');

  // Add a record through the inline form.
  await app.press('Add record');
  await app.type('New record key', 'thanks');
  await app.press('Create record');
  await app.waitFor('thanks');
  expect(app.texts('last-intent')[0]).toContain('"type":"add-record"');

  // Search narrows the grid to the farewell row only.
  await app.type('Search dictionary', 'bye');
  expect(app.shows('greeting')).toBe(false);
  expect(app.shows('farewell')).toBe(true);
  await app.clear('Search dictionary');

  // Editing an inherited cell commits one set-cell intent on Enter.
  await app.clear('fr farewell');
  await app.type('fr farewell', 'Au revoir');
  await app.keyboard.press('enter');
  await app.waitFor('Au revoir');
  expect(app.texts('last-intent')[0]).toContain('"type":"set-cell"');

  // The override reset button clears back to the inherited base value.
  await app.press('Clear override for fr greeting');
  expect(app.shows('Clear override for fr greeting')).toBe(false);
  expect(app.texts('last-intent')[0]).toContain('"type":"clear-override"');

  // Workbook import: preview lists the new record, apply emits the intent.
  await app.press('Import workbook');
  await app.waitFor('new1');
  await app.press('Apply import');
  await app.waitFor('Import workbook');
  expect(app.texts('last-intent')[0]).toContain('"type":"apply-workbook-import"');
  expect(app.shows('new1')).toBe(false);
});
