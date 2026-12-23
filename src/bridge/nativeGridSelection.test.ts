import { expect, test } from 'nsh/test';
import { configureSelection, selectedFields, toggleWorkbookColumn, workbookIds } from './nativeGridSelection';

const face = { kind: 'face-header', face: 'front', label: 'Front' } as const;
const header = { kind: 'block-header', blockId: 'number', label: 'Number' } as const;

test('table config round-trips a header without fields and deletes the empty table', () => {
  expect(selectedFields(undefined)).toEqual({});
  const included = configureSelection(undefined, face, 'number');
  expect(included).toEqual({ blocks: { number: [] } });
  const withField = configureSelection(included, header, 'field:content');
  expect(withField).toEqual({ blocks: { number: ['content'] } });
  expect(configureSelection(withField, header, 'field:content')).toEqual(included);
  expect(configureSelection(included, header, 'remove')).toBe(undefined);
});

test('reserved menu verbs and property names stay usable as data', () => {
  const included = configureSelection(undefined, face, '__proto__');
  const next = configureSelection(included, { ...header, blockId: '__proto__' }, 'field:remove');
  expect(Object.entries(selectedFields(next))).toEqual([['__proto__', ['remove']]]);
});

test('workbook selection uses document order, filters stale ids and preserves an explicit empty set', () => {
  const ids = ['b', 'a'];
  const data = { exportInstanceIds: ['a', 'deleted'], blocks: { base: ['shape'] }, other: 7 };
  expect(workbookIds(undefined, ids)).toEqual(ids);
  expect(toggleWorkbookColumn(data, ids, 'b')).toEqual({ ...data, exportInstanceIds: ids });
  expect(toggleWorkbookColumn(data, ids, 'a')).toEqual({ ...data, exportInstanceIds: [] });
  expect(workbookIds({ exportInstanceIds: [] }, ids)).toEqual([]);
});

test('removing a row does not delete its block, instance selection or unrelated metadata', () => {
  const config = { blocks: { number: ['width', 'content', 'width'] }, exportInstanceIds: ['red-7'], extra: 1 };
  const cleared = configureSelection(config, { ...header, kind: 'field-row', fieldKey: 'content', control: 'richText' }, 'remove');
  expect(cleared).toEqual({ ...config, blocks: { number: ['width'] } });
  expect(configureSelection(cleared, header, 'remove')).toEqual({ ...config, blocks: {} });
  expect(config.blocks.number).toHaveLength(3);
});
