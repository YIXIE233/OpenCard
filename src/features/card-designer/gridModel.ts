import type { CardBlockType } from '../card-properties/types';

export const BLUEPRINT_CARD_ID = '__blueprint__';
export type CardFace = 'front' | 'back';

export interface GridColumn {
  readonly cardId: string;
  readonly label: string;
  readonly renameValue?: string;
  readonly width?: number;
  readonly excludeFromExport?: boolean;
}
export interface GridChoice { key: string; label: string; category?: string; active?: boolean }
export type GridColumnOperation = 'rename' | 'duplicate' | 'delete' | 'exclude';
export interface GridField {
  readonly kind: 'field-row';
  readonly blockId: string;
  readonly fieldKey: string;
  readonly label: string;
  readonly control: 'string' | 'number' | 'boolean' | 'color' | 'richText' | 'enum' | 'binding' | 'resource';
  readonly icon?: string;
  readonly options?: readonly { label: string; value: string }[];
  readonly custom?: boolean;
  readonly multiline?: boolean;
}
export type GridRow = GridField
  | { readonly kind: 'face-header'; readonly label: string; readonly face: CardFace }
  | { readonly kind: 'block-header'; readonly label: string; readonly blockId: string; readonly blockType?: CardBlockType };

export interface CellAddress {
  readonly cardId: string;
  readonly blockId: string;
  readonly fieldKey: string;
}
export interface CellProjection {
  readonly value: string;
  readonly preview?: string;
  readonly origin: 'blueprint' | 'inherited' | 'overridden' | 'cleared';
  readonly readonly?: boolean;
  readonly resettable?: boolean;
}
export type GridIntent =
  | { type: 'write'; cell: CellAddress; value: string }
  | { type: 'reset' | 'richText'; cell: CellAddress }
  | { type: 'select'; cardId: string }
  | { type: 'addInstance' | 'exportWorkbook' | 'importWorkbook' };

export interface GridPorts {
  rowChoices?(row: GridRow): readonly GridChoice[];
  configureRow?(row: GridRow, key: string): void;
  columnAction?(column: GridColumn, action: GridColumnOperation, name?: string): void;
  clearCell?(cell: CellAddress): void;
  pickResource?(cell: CellAddress): void;
  // Ordered metadata only. readCell is called lazily by mounted, visible cells.
  columns(): readonly GridColumn[];
  rows(): readonly GridRow[];
  readCell(cell: CellAddress): CellProjection;
  dispatch(intent: GridIntent): void;
}

export interface GridApi {
  revealCell(cardId: string, blockId: string, fieldKey: string, characterOffset?: number): boolean;
  finishEdit(): void;
}
export interface GridLease {
  readonly options?: GridField['options'];
  readonly cell: CellAddress;
  readonly control: GridField['control'];
  readonly label: string;
  readonly initial: string;
  readonly multiline: boolean;
  readonly characterOffset?: number;
}

export function sameCell(a: CellAddress | null, b: CellAddress): boolean {
  return a?.cardId === b.cardId && a.blockId === b.blockId && a.fieldKey === b.fieldKey;
}

export function rowKey(row: GridRow): string {
  if (row.kind === 'face-header') return 'face:' + row.face;
  if (row.kind === 'block-header') return 'block:' + row.blockId;
  return fieldId(row);
}

function fieldId(row: Pick<GridField, 'blockId' | 'fieldKey'>) {
  return row.blockId.length + ':' + row.blockId + row.fieldKey;
}

export const FIELD_WIDTH = 232;
export const REVEAL_MS = 1600;
export interface GridRowSizes { normal: number; expanded: number }

// CSS overflow:auto reserves a gutter only when needed. Either axis can make the other overflow.
export function gridViewport(width: number, height: number, tableWidth: number, tableHeight: number, gutter: number) {
  const right = tableHeight > height - (tableWidth > width ? gutter : 0) ? gutter : 0;
  const bottom = tableWidth > width - right ? gutter : 0;
  return { width: Math.max(0, width - right), height: Math.max(0, height - bottom), right, bottom };
}

export function rowHeight(row: GridRow, expanded?: CellAddress, sizes?: GridRowSizes): number {
  if (row.kind === 'field-row' && expanded && row.blockId === expanded.blockId && row.fieldKey === expanded.fieldKey) {
    return sizes?.expanded ?? 84;
  }
  return sizes?.normal ?? (row.kind === 'face-header' ? 36 : row.kind === 'block-header' ? 28 : 30);
}

export function rowMetrics(rows: readonly GridRow[], expanded?: CellAddress, sizes?: GridRowSizes) {
  const fields = new Map<string, number>();
  const faces = new Map<string, CardFace>();
  let face: CardFace | undefined;
  const edges = [0];
  rows.forEach((row, i) => {
    if (row.kind === 'face-header') face = row.face;
    if (row.kind === 'field-row') {
      fields.set(fieldId(row), i);
      if (face) faces.set(row.blockId, face);
    }
    edges.push(edges[i] + rowHeight(row, expanded, sizes));
  });
  return {
    indexOf: (cell: CellAddress) => fields.get(fieldId(cell)),
    faceOf: (cell: CellAddress) => faces.get(cell.blockId),
    edges, average: rows.length ? edges[rows.length] / rows.length : sizes?.normal ?? 30,
  };
}

export function columnMetrics(columns: readonly GridColumn[], dpr: number, fieldWidth = FIELD_WIDTH) {
  const index = new Map<string, number>();
  const edges = [0];
  let sum = 0;
  const slots = columns.map((column, i) => {
    sum += Math.max(96, column.width ?? 260);
    edges.push(Math.round(sum * dpr) / dpr);
    index.set(column.cardId, i);
    return { column, left: fieldWidth + edges[i], width: edges[i + 1] - edges[i] };
  });
  return { index, edges, slots, fieldWidth, tail: fieldWidth + edges[columns.length] };
}

export type ColumnSlot = ReturnType<typeof columnMetrics>['slots'][number];

// First interval whose right edge is strictly past x, including partially visible columns.
function columnAt(edges: readonly number[], x: number): number {
  let low = 0;
  let high = edges.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (edges[mid + 1] <= x) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function visibleColumns(metrics: ReturnType<typeof columnMetrics>, offset: number, width: number) {
  const start = Math.max(0, columnAt(metrics.edges, offset) - 2);
  const end = columnAt(metrics.edges, offset + Math.max(0, width - metrics.fieldWidth)) + 3;
  return metrics.slots.slice(start, end);
}

export function nearestOffset(edges: readonly number[], index: number, offset: number, size: number) {
  return Math.min(edges[index], Math.max(offset, edges[index + 1] - size));
}
