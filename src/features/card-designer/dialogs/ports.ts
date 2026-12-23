import { RESERVED_FIELD_KEYS } from '../../card-properties/fieldDefinitions';

// Typed ports and pure projections for the designer dialogs.
// Dialogs receive narrow read-only projections and emit structured intents;
// they never hold a mirror of the document.

export interface CombinationCard {
  id: string;
  name: string;
}

export interface DesignerInstanceProjection {
  id: string;
  name?: string;
  label?: string;
  extends?: readonly string[];
}

export type CombinationColumns = readonly (readonly string[])[];

export interface CombinationRequest {
  columns: readonly (readonly CombinationCard[])[];
  excludeFromExport: boolean;
}

export interface CombinationListItem {
  ids: readonly string[];
  name: string;
  exists: boolean;
}

export const MAX_COMBINATIONS = 1000;

export function instanceDisplayName(instance: DesignerInstanceProjection): string {
  return instance.label || instance.name || instance.id;
}

export function countCombinations(columns: CombinationColumns): number {
  const nonEmpty = columns.filter((column) => column.length > 0);
  if (nonEmpty.length < 2) return 0;
  return nonEmpty.reduce((total, column) => total * column.length, 1);
}

const combinationKey = (ids: readonly string[]) => JSON.stringify([...ids].sort());

export function listCombinations(
  instances: readonly DesignerInstanceProjection[],
  columns: CombinationColumns,
): CombinationListItem[] {
  const nonEmpty = columns.filter((column) => column.length > 0);
  if (nonEmpty.length < 2 || countCombinations(columns) > MAX_COMBINATIONS) return [];
  let combos: string[][] = [[]];
  for (const column of nonEmpty) {
    const next: string[][] = [];
    for (const acc of combos) {
      for (const id of column) next.push([...acc, id]);
    }
    combos = next;
  }
  const names = new Map(instances.map(item => [item.id, instanceDisplayName(item)]));
  const existing = new Set(instances.map(item => combinationKey(item.extends ?? [])));
  return combos.map((ids) => ({
    ids,
    name: ids.map(id => names.get(id) ?? id).join(' '),
    exists: existing.has(combinationKey(ids)),
  }));
}

export function combinedName(names: readonly string[]): string {
  return names.join(' ');
}

export function splitCombinationNames(text: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of text.split(/[、,，]/)) {
    const name = part.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    result.push(name);
  }
  return result;
}

export interface CardCombinationPort {
  instances: readonly DesignerInstanceProjection[];
  initialCards?: readonly string[];
  createCardId?: () => string;
  onSubmit: (request: CombinationRequest) => void;
}

export interface WorkbookBlockRename {
  blockId: string;
  previousName: string;
  nextName: string;
}

export interface WorkbookNewInstance {
  id: string;
  name?: string;
  label?: string;
}

export interface WorkbookImportProjection {
  updateCount: number;
  updatedCells?: readonly { label: string; before?: string; after?: string }[];
  blockRenames: readonly WorkbookBlockRename[];
  newInstances: readonly WorkbookNewInstance[];
  warnings: readonly string[];
}

export function workbookHasChanges(result: WorkbookImportProjection): boolean {
  return result.updateCount > 0
    || result.blockRenames.length > 0
    || result.newInstances.length > 0;
}

export interface WorkbookImportPort {
  result: WorkbookImportProjection;
  onConfirm: () => void;
}

export interface CustomBlockFieldProjection {
  key: string;
  title?: string;
}

export interface CustomBlockExportRequest {
  fieldKeys: string[];
}

export interface CustomBlockExportPort {
  fields: readonly CustomBlockFieldProjection[];
  onSubmit: (request: CustomBlockExportRequest) => void;
}

export type AdditionalFieldMode = 'create' | 'edit';

export interface AdditionalFieldTypeOption {
  value: string;
  label: string;
}

export interface AdditionalFieldFilter {
  target?: string;
  pattern?: string;
}

export interface AdditionalFieldDefinition {
  fieldType: string;
  title?: string;
  minLength?: number;
  maxLength?: number;
  multiline?: boolean;
  options?: string[];
  presentation?: string;
  min?: number;
  max?: number;
  step?: number;
  filter?: AdditionalFieldFilter;
  [key: string]: unknown;
}

export interface AdditionalFieldSubmitRequest {
  fieldKey: string;
  definition: AdditionalFieldDefinition;
}

export interface AdditionalFieldPort {
  mode: AdditionalFieldMode;
  fieldTypes: readonly AdditionalFieldTypeOption[];
  initialFieldKey?: string;
  initialFieldType?: string;
  initialDefinition?: AdditionalFieldDefinition;
  reservedKeys?: readonly string[];
  canRemove?: boolean;
  onSubmit: (request: AdditionalFieldSubmitRequest) => void;
  onRemove?: () => void;
}

export const DEFAULT_ADDITIONAL_FIELD_TYPES: readonly AdditionalFieldTypeOption[] = [
  { value: 'string', label: '文本' },
  { value: 'richText', label: '富文本' },
  { value: 'filePath', label: '文件路径' },
  { value: 'imageSource', label: '图片来源' },
  { value: 'fontFamily', label: '字体' },
  { value: 'customBlockSource', label: '自定义块' },
  { value: 'anchorPosition', label: '锚点位置' },
  { value: 'alignPosition', label: '水平对齐' },
  { value: 'verticalAlignPosition', label: '垂直对齐' },
  { value: 'flowDirection', label: '流向' },
  { value: 'number', label: '数字' },
  { value: 'boolean', label: '布尔' },
  { value: 'color', label: '颜色' },
];

export type AdditionalFieldKeyError = 'required' | 'invalid' | 'duplicate' | null;

export function validateAdditionalFieldKey(
  key: string,
  reservedKeys: readonly string[] = [],
): AdditionalFieldKeyError {
  const trimmed = key.trim();
  if (!trimmed) return 'required';
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) return 'invalid';
  const lower = trimmed.toLowerCase();
  if ([...RESERVED_FIELD_KEYS, ...reservedKeys].some((reserved) => reserved.toLowerCase() === lower)) {
    return 'duplicate';
  }
  return null;
}

export function additionalFieldKeyErrorText(code: AdditionalFieldKeyError): string {
  if (code === 'required') return '请输入属性 Key。';
  if (code === 'invalid') return 'Key 必须以字母或下划线开头，并且只能包含字母、数字和下划线。';
  if (code === 'duplicate') return '该 Key 与现有属性重复。';
  return '';
}

export type AdditionalFieldDefinitionErrorCode =
  | 'unsupportedType'
  | 'invalidLength'
  | 'lengthRange'
  | 'invalidOption'
  | 'duplicateOption'
  | 'presentationWithoutOptions'
  | 'invalidNumber'
  | 'numberRange'
  | 'invalidStep'
  | null;

export function validateAdditionalFieldDefinition(
  definition: AdditionalFieldDefinition,
): AdditionalFieldDefinitionErrorCode {
  if (!DEFAULT_ADDITIONAL_FIELD_TYPES.some(type => type.value === definition.fieldType)) return 'unsupportedType';
  if (definition.fieldType === 'string') {
    const { minLength, maxLength, options, presentation } = definition;
    const badLength = (value: number | undefined) =>
      value !== undefined && (!Number.isInteger(value) || value < 0);
    if (badLength(minLength) || badLength(maxLength)) return 'invalidLength';
    if (minLength !== undefined && maxLength !== undefined && minLength > maxLength) {
      return 'lengthRange';
    }
    if (options) {
      const trimmed = options.map((option) => option.trim());
      if (trimmed.some((option) => option === '')) return 'invalidOption';
      if (new Set(trimmed).size !== trimmed.length) return 'duplicateOption';
    }
    if (presentation && (!options || options.length === 0)) {
      return 'presentationWithoutOptions';
    }
  }
  if (definition.fieldType === 'number') {
    const { min, max, step } = definition;
    const badNumber = (value: number | undefined) =>
      value !== undefined && !Number.isFinite(value);
    if (badNumber(min) || badNumber(max)) return 'invalidNumber';
    if (min !== undefined && max !== undefined && min > max) return 'numberRange';
    if (step !== undefined && (!Number.isFinite(step) || step <= 0)) return 'invalidStep';
  }
  return null;
}

export function additionalFieldDefinitionErrorText(
  code: AdditionalFieldDefinitionErrorCode,
): string {
  if (code === 'unsupportedType') return '不支持该属性类型。';
  if (code === 'invalidLength') return '文本长度必须是大于等于 0 的整数。';
  if (code === 'lengthRange') return '最短长度不能大于最长长度。';
  if (code === 'invalidOption') return '候选值不能为空。';
  if (code === 'duplicateOption') return '候选值不能重复。';
  if (code === 'presentationWithoutOptions') return '配置候选值控件前请先添加候选值。';
  if (code === 'invalidNumber') return '最小值和最大值必须是有效数字。';
  if (code === 'numberRange') return '最小值不能大于最大值。';
  if (code === 'invalidStep') return '步长必须是大于 0 的有效数字。';
  return '';
}

export interface CardDimensionApplyRequest {
  width: number;
  height: number;
  presetId: string | null;
}

export interface CardDimensionPort {
  width: number;
  height: number;
  onApply: (request: CardDimensionApplyRequest) => void;
}

export type DesignerDialogKind =
  | 'combination'
  | 'workbook'
  | 'customBlock'
  | 'additional'
  | 'dimensions';

export interface DesignerDialogPorts {
  combination?: CardCombinationPort;
  workbook?: WorkbookImportPort;
  customBlock?: CustomBlockExportPort;
  additional?: AdditionalFieldPort;
  dimensions?: CardDimensionPort;
}
