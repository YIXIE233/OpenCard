// Native dictionary contracts: narrow read-only projections in, structured
// intents out (FINAL_ARCHITECTURE §2.2). The host owns the document; this
// module only describes the grid shape and pure key/cell rules shared with
// the old workspace model so UI guards never invent their own semantics.

export const DICTIONARY_BASE_COLUMN_KEY = '$base';

// Same patterns as projectDictionary.ts in the Tauri codebase.
export const dictionaryRecordKeyPattern = /^(?![0-9])[A-Za-z0-9_.-]+$/;
export const dictionaryLanguageKeyPattern = /^[A-Za-z]{2,8}(?:[-_][A-Za-z0-9]{2,8})*$/;

export interface DictionaryColumn {
  key: string;
  kind: 'base' | 'language';
  sourceKey?: string;
  label: string;
  active: boolean;
}

// `value` is the resolved display text. Language cells are `inherited`
// when they have no own override and fall back to the base text;
// `overridden` marks an explicit override entry for that record.
export interface DictionaryCell {
  columnKey: string;
  recordKey: string;
  value: string;
  inherited: boolean;
  overridden: boolean;
}

export interface DictionaryRow {
  key: string;
  cells: readonly DictionaryCell[];
}

// Narrow projection: the host resolves inheritance before this crosses the
// bridge, so the editor never sees or rewrites the whole dictionary file.
export interface DictionaryProjection {
  rev: string;
  activeLanguage: string | null;
  missingActiveLanguage: boolean;
  canExportWorkbook: boolean;
  columns: readonly DictionaryColumn[];
  rows: readonly DictionaryRow[];
}

// Host-side source shape, only used by tests and projection builders.
export interface DictionarySource {
  active?: string;
  base?: Record<string, string>;
  languages?: Record<string, Record<string, string>>;
}

// An xlsx import preview is identified by `importId`; applying it is a
// host-side operation, so no dictionary copy crosses the bridge.
export interface DictionaryWorkbookPreview {
  importId: string;
  addedRecords: readonly string[];
  addedLanguages: readonly string[];
  updatedCells: number;
}

export type DictionaryIntent =
  | { type: 'set-cell'; columnKey: string; recordKey: string; value: string }
  | { type: 'clear-override'; language: string; recordKey: string }
  | { type: 'set-active-language'; language: string | null }
  | { type: 'add-record'; recordKey: string }
  | { type: 'add-language'; language: string }
  | { type: 'delete-record'; recordKey: string }
  | { type: 'delete-language'; language: string }
  | { type: 'export-workbook' }
  | { type: 'request-workbook-import' }
  | { type: 'apply-workbook-import'; importId: string }
  | { type: 'cancel-workbook-import'; importId: string };

const identity = (value: string) => value.toLocaleLowerCase();

export function buildDictionaryProjection(
  source: DictionarySource,
  rev = '',
): DictionaryProjection {
  const base = source.base ?? {};
  const languages = source.languages ?? {};
  const activeId = identity(source.active ?? '');
  const columns: DictionaryColumn[] = [
    { key: DICTIONARY_BASE_COLUMN_KEY, kind: 'base', label: 'Base', active: !source.active },
    ...Object.keys(languages).map((key): DictionaryColumn => ({
      key,
      kind: 'language',
      sourceKey: key,
      label: key,
      active: identity(key) === activeId,
    })),
  ];
  const rows: DictionaryRow[] = Object.keys(base).map((recordKey) => ({
    key: recordKey,
    cells: columns.map((column): DictionaryCell => {
      if (column.kind === 'base') {
        return {
          columnKey: column.key, recordKey, value: base[recordKey] ?? '',
          inherited: false, overridden: true,
        };
      }
      const overrides = languages[column.sourceKey ?? ''] ?? {};
      const overridden = Object.prototype.hasOwnProperty.call(overrides, recordKey);
      return {
        columnKey: column.key, recordKey,
        value: overridden ? overrides[recordKey] ?? '' : base[recordKey] ?? '',
        inherited: !overridden, overridden,
      };
    }),
  }));
  return {
    rev,
    activeLanguage: source.active ?? null,
    missingActiveLanguage: Boolean(
      source.active && !columns.some((c) => c.kind === 'language' && c.active),
    ),
    canExportWorkbook: Object.keys(base).length > 0,
    columns,
    rows,
  };
}

export function canUseDictionaryRecordKey(
  existing: readonly string[], candidate: string, current?: string,
): boolean {
  const key = candidate.trim();
  return dictionaryRecordKeyPattern.test(key) && !existing.some((e) => (
    identity(e) === identity(key) && identity(e) !== identity(current ?? '')
  ));
}

export function canUseDictionaryLanguageKey(
  existing: readonly string[], candidate: string, current?: string,
): boolean {
  const key = candidate.trim();
  return dictionaryLanguageKeyPattern.test(key) && !existing.some((e) => (
    identity(e) === identity(key) && identity(e) !== identity(current ?? '')
  ));
}

export function filterDictionaryRows(
  rows: readonly DictionaryRow[], query: string,
): readonly DictionaryRow[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter((row) => (
    row.key.toLowerCase().includes(needle)
    || row.cells.some((cell) => cell.value.toLowerCase().includes(needle))
  ));
}

// Clearing a language cell removes the override and falls back to the base
// text, matching workbook import (empty / =$B<row> means "inherit again").
// Clearing a base cell writes an explicit empty base value instead.
export function dictionaryCellEditIntent(
  column: DictionaryColumn, recordKey: string, value: string,
): DictionaryIntent {
  if (column.kind === 'language' && value === '') {
    return { type: 'clear-override', language: column.sourceKey ?? column.key, recordKey };
  }
  return { type: 'set-cell', columnKey: column.key, recordKey, value };
}

export function resolveDictionaryCell(
  projection: DictionaryProjection, recordKey: string, columnKey: string,
): DictionaryCell | null {
  const row = projection.rows.find((r) => r.key === recordKey);
  return row?.cells.find((c) => c.columnKey === columnKey) ?? null;
}

export function workbookPreviewHasChanges(preview: DictionaryWorkbookPreview | null): boolean {
  return Boolean(preview && (
    preview.addedRecords.length > 0 || preview.addedLanguages.length > 0
    || preview.updatedCells > 0
  ));
}
