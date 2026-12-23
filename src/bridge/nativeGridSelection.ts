import type { GridRow } from '../features/card-designer/gridModel';
import { record } from '../features/app-state';

export type Selection = Record<string, string[]>;

// Absence of a block differs from an included header with no fields.
export function selectedFields(raw: unknown): Selection {
  const entries = Object.entries(record(record(raw).blocks));
  return Object.fromEntries(entries.filter(([id, keys]) => id && Array.isArray(keys)).map(([id, value]) => {
    const keys = (value as unknown[]).filter((key): key is string => typeof key === 'string' && key.length > 0);
    return [id, [...new Set(keys)]];
  }));
}

export function configureSelection(raw: unknown, row: GridRow, key: string) {
  const data = record(raw);
  const blocks = selectedFields(raw);
  if (row.kind === 'face-header') {
    if (Object.hasOwn(blocks, key)) delete blocks[key];
    else return { ...data, blocks: { ...blocks, [key]: [] } };
  } else if (row.kind === 'block-header' && key === 'remove') {
    delete blocks[row.blockId];
  } else {
    const fields = Object.hasOwn(blocks, row.blockId) ? blocks[row.blockId]! : [];
    const field = row.kind === 'field-row' ? row.fieldKey : key.replace(/^field:/, '');
    const next = fields.includes(field) || row.kind === 'field-row' ? fields.filter(f => f !== field) : [...fields, field];
    return { ...data, blocks: { ...blocks, [row.blockId]: next } };
  }
  if (!Object.keys(blocks).length && !Object.keys(data).some(k => k !== 'blocks')) return undefined;
  return { ...data, blocks };
}

export function workbookIds(raw: unknown, ordered: readonly string[]) {
  const configured = record(raw).exportInstanceIds;
  const selected = new Set(Array.isArray(configured) ? configured : ordered);
  return ordered.filter(id => selected.has(id));
}

export function toggleWorkbookColumn(raw: unknown, ordered: readonly string[], id: string) {
  const selected = new Set(workbookIds(raw, ordered));
  if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  return { ...record(raw), blocks: selectedFields(raw), exportInstanceIds: ordered.filter(key => selected.has(key)) };
}
