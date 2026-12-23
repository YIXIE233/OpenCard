import { t } from '../../foundation/i18n';
import type {
  AdditionalFieldDefinition,
  BasePropertyFieldType,
  CardFieldDefinition,
  PropertyCategoryId,
  PropertyFieldType,
} from './types';
import { BASE_PROPERTY_FIELD_TYPES, PROPERTY_CATEGORY_IDS } from './types';

// ===== Category metadata (15 categories, original schema order) =====
export interface CategoryDefinition {
  id: PropertyCategoryId;
  title: string;
  icon: string;
}

export const CATEGORY_DEFINITIONS: readonly CategoryDefinition[] = [
  { id: 'general', get title() { return categoryTitle('general'); }, icon: 'mdiKeyOutline' },
  { id: 'content', get title() { return categoryTitle('content'); }, icon: 'mdiFormatText' },
  { id: 'size', get title() { return categoryTitle('size'); }, icon: 'mdiNumeric' },
  { id: 'container', get title() { return categoryTitle('container'); }, icon: 'mdiLandRowsVertical' },
  { id: 'position', get title() { return categoryTitle('position'); }, icon: 'mdiCompassOutline' },
  { id: 'transform', get title() { return categoryTitle('transform'); }, icon: 'mdiMatrix' },
  { id: 'layer', get title() { return categoryTitle('layer'); }, icon: 'mdiLayersOutline' },
  { id: 'textStyle', get title() { return categoryTitle('textStyle'); }, icon: 'mdiFormatBold' },
  { id: 'textLayout', get title() { return categoryTitle('textLayout'); }, icon: 'mdiFormatAlignLeft' },
  { id: 'surface', get title() { return categoryTitle('surface'); }, icon: 'mdiFormatColorFill' },
  { id: 'graphicStyle', get title() { return categoryTitle('graphicStyle'); }, icon: 'mdiPaletteOutline' },
  { id: 'customFields', get title() { return categoryTitle('customFields'); }, icon: 'mdiVariable' },
  { id: 'advanced', get title() { return categoryTitle('advanced'); }, icon: 'mdiCodeBraces' },
  { id: 'data', get title() { return categoryTitle('data'); }, icon: 'mdiDatabaseOutline' },
  { id: 'uncategorized', get title() { return categoryTitle('uncategorized'); }, icon: 'mdiFileTreeOutline' },
];

export function categoryTitle(id: PropertyCategoryId): string {
  return t('propertyEditor.categories.' + id);
}

// Only translate schema keys. User labels, arbitrary values and persisted enum IDs stay intact.
export function fieldTitle(key: string, fallback = key): string {
  const path = key === 'packaged' || key === 'additionalFieldDefinition' ? 'editorUi.fields.' + key
    : 'propertyEditor.fields.' + (key === 'color' ? 'textColor' : key);
  const title = t(path);
  return title === path ? fallback : title;
}

export function optionTitle(key: string, value: string): string {
  let prefix: string;
  switch (key) {
    case 'fontWeight': prefix = 'propertyEditor.fontWeight.'; break;
    case 'arrange': prefix = 'propertyEditor.slotArrange.'; break;
    case 'anchor': case 'transformAnchor': case 'textAlign': case 'verticalAlign':
    case 'direction': case 'align': prefix = 'editorUi.position.'; break;
    case 'strokeAlignment': case 'strokeJoin': case 'strokeCap': case 'borderStyle': case 'strokeStyle':
    case 'writingMode': case 'shape': case 'fit': case 'maskFit': case 'visible': case 'clip': case 'packaged':
      prefix = value === 'center' ? 'editorUi.position.' : 'editorUi.option.';
      break;
    default: return value;
  }
  const label = t(prefix + value);
  return label === prefix + value ? value : label;
}

export function categoryIcon(id: PropertyCategoryId): string {
  return CATEGORY_DEFINITIONS.find((c) => c.id === id)?.icon ?? 'mdiFileTreeOutline';
}

// "strokeMiterLimit" -> "Stroke Miter Limit"; "transformAnchor" -> "Transform Anchor".
export function humanizeKey(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

// ===== Shared enum option sets (original schema) =====
export const ANCHOR_OPTIONS: readonly string[] = [
  'lt', 'ct', 'rt', 'lc', 'cc', 'rc', 'lb', 'cb', 'rb',
];
export const ALIGN_OPTIONS: readonly string[] = ['start', 'center', 'end', 'justify'];
export const VERTICAL_ALIGN_OPTIONS: readonly string[] = ['top', 'center', 'bottom'];
export const FLOW_DIRECTION_OPTIONS: readonly string[] = ['lr', 'rl', 'tb', 'bt'];
export const WRITING_MODE_OPTIONS: readonly string[] = [
  'horizontal-tb', 'vertical-rl', 'vertical-lr',
];
export const FONT_WEIGHT_OPTIONS: readonly string[] = ['light', 'normal', 'bold'];
export const IMAGE_FIT_OPTIONS: readonly string[] = ['cover', 'contain', 'fill'];
export const QR_ERROR_CORRECTION_OPTIONS: readonly string[] = ['L', 'M', 'Q', 'H'];
export const SHAPE_OPTIONS: readonly string[] = [
  'rectangle', 'ellipse', 'line', 'triangle', 'diamond',
];
export const LINE_STYLE_OPTIONS: readonly string[] = ['solid', 'dashed', 'dotted'];
export const STROKE_ALIGNMENT_OPTIONS: readonly string[] = ['inside', 'center', 'outside'];
export const STROKE_JOIN_OPTIONS: readonly string[] = ['miter', 'round', 'bevel'];
export const STROKE_CAP_OPTIONS: readonly string[] = ['butt', 'round', 'square'];
export const ARRANGE_OPTIONS: readonly string[] = ['stack', 'row'];
export const CSS_LENGTH_AUTOCOMPLETE: readonly string[] = ['mm', 'pt', '%'];

// ===== Persisted defaults (PARITY_INVENTORY §2.1) =====
export const BASE_BLOCK_DEFAULTS: Readonly<Record<string, unknown>> = {
  id: '',
  name: '',
  notes: '',
  visible: 'true',
  width: '32%',
  height: '18%',
  translateX: '0mm',
  translateY: '0mm',
  scaleX: '1',
  scaleY: '1',
  transformAnchor: 'cc',
  zIndex: '0',
  rotation: '0',
  opacity: '1',
  borderColor: '#000000',
  borderWidth: '0',
  borderStyle: 'solid',
  borderRadius: '',
  background: '',
};

export const BLOCK_TYPE_DEFAULTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  'text-block': {
    content: '',
    fontSize: '3.5mm',
    fontFamily: '',
    fontWeight: 'normal',
    color: '#000000',
    textAlign: 'start',
    verticalAlign: 'top',
    lineHeight: '150%',
    writingMode: 'horizontal-tb',
  },
  'image-block': {
    source: '',
    maskSource: '',
    maskFit: 'contain',
    fit: 'cover',
    outlineColor: '#000000',
    outlineWidth: '0mm',
    shadowColor: '',
    shadowBlur: '1mm',
    shadowOffsetX: '0.5mm',
    shadowOffsetY: '0.5mm',
  },
  'qrcode-block': {
    content: '',
    errorCorrection: 'M',
    foreground: '#000000',
    backgroundColor: '#FFFFFF',
    quietZone: '4',
  },
  'shape-block': {
    shape: 'rectangle',
    fill: '#7C6CFF',
    stroke: '#000000',
    strokeWidth: '0',
    strokeStyle: 'solid',
    strokeAlignment: 'center',
    strokeJoin: 'miter',
    strokeCap: 'butt',
    strokeMiterLimit: '4',
  },
  'slot-block': { slot: '', arrange: 'stack' },
  'simple-container-block': { packaged: 'false', clip: 'false', children: [] },
  'flow-container-block': {
    packaged: 'false', clip: 'false', children: [], direction: 'lr', gap: '2mm',
  },
  'custom-block': { source: '' },
};

export const LOCATION_DEFAULTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  'simple-container-location': { anchor: 'lt', x: '0mm', y: '0mm' },
  'flow-container-location': { index: '0', align: 'start' },
};

// Full persisted default record for a block type (base merged with per-type).
export function getBlockDefaults(recordType: string): Record<string, unknown> {
  const own = BLOCK_TYPE_DEFAULTS[recordType] ?? LOCATION_DEFAULTS[recordType] ?? {};
  if (recordType === 'custom-block') return { ...own };
  return { ...BASE_BLOCK_DEFAULTS, ...own };
}

// ===== Non-overridable identity keys (lowercased match, schema contract) =====
export const NON_OVERRIDABLE_FIELD_KEYS: readonly string[] = [
  'type', 'id', 'additionalfielddefinition', 'children', 'faces', 'instances', 'data', 'packageid',
];

export function isNonOverridableFieldKey(key: string): boolean {
  return NON_OVERRIDABLE_FIELD_KEYS.includes(key.toLowerCase());
}

// ===== Definition factory =====
function def(
  key: string,
  fieldType: PropertyFieldType,
  category: PropertyCategoryId,
  extra: Partial<CardFieldDefinition> = {},
): CardFieldDefinition {
  return { key, get title() { return fieldTitle(extra.displayFieldKey ?? key, humanizeKey(key)); }, fieldType, category, ...extra };
}

const BASE_FIELDS: readonly CardFieldDefinition[] = [
  def('name', 'string', 'general', { bindingScopes: ['dictionary'], acceptsBinding: true }),
  def('notes', 'string', 'general', { multiline: true }),
  def('width', 'string', 'size', { autocomplete: CSS_LENGTH_AUTOCOMPLETE, defaultUnit: 'mm' }),
  def('height', 'string', 'size', { autocomplete: CSS_LENGTH_AUTOCOMPLETE, defaultUnit: 'mm' }),
  def('transformAnchor', 'anchorPosition', 'transform'),
  def('translateX', 'string', 'transform', { autocomplete: CSS_LENGTH_AUTOCOMPLETE, defaultUnit: 'mm' }),
  def('translateY', 'string', 'transform', { autocomplete: CSS_LENGTH_AUTOCOMPLETE, defaultUnit: 'mm' }),
  def('rotation', 'number', 'transform', { suffix: 'deg' }),
  def('scaleX', 'number', 'transform'),
  def('scaleY', 'number', 'transform'),
  def('visible', 'boolean', 'layer'),
  def('zIndex', 'number', 'layer'),
  def('opacity', 'number', 'layer', { min: 0, max: 1, step: 0.05 }),
  def('background', 'color', 'surface'),
  def('borderColor', 'color', 'surface'),
  def('borderWidth', 'number', 'surface', { min: 0 }),
  def('borderStyle', 'string', 'surface', { options: LINE_STYLE_OPTIONS }),
  def('borderRadius', 'string', 'surface', { defaultUnit: 'mm' }),
  def('id', 'string', 'advanced', { readonly: true, hidden: true, unremovable: true }),
  def('type', 'string', 'advanced', { readonly: true, hidden: true, unremovable: true }),
  def('additionalFieldDefinition', 'object', 'data', { hidden: true }),
];

const TYPE_FIELDS: Readonly<Record<string, readonly CardFieldDefinition[]>> = {
  'text-block': [
    def('content', 'richText', 'content', { acceptsBinding: true }),
    def('fontFamily', 'fontFamily', 'textStyle'),
    def('fontSize', 'string', 'textStyle', { autocomplete: CSS_LENGTH_AUTOCOMPLETE, defaultUnit: 'mm' }),
    def('fontWeight', 'string', 'textStyle', { options: FONT_WEIGHT_OPTIONS }),
    def('color', 'color', 'textStyle', { displayFieldKey: 'textColor' }),
    def('lineHeight', 'string', 'textLayout', { defaultUnit: '%' }),
    def('textAlign', 'alignPosition', 'textLayout'),
    def('verticalAlign', 'verticalAlignPosition', 'textLayout'),
    def('writingMode', 'string', 'textLayout', { options: WRITING_MODE_OPTIONS }),
  ],
  'image-block': [
    def('source', 'imageSource', 'content', { allowRemote: true }),
    def('maskSource', 'imageSource', 'content', { allowRemote: true }),
    def('fit', 'string', 'content', { options: IMAGE_FIT_OPTIONS }),
    def('maskFit', 'string', 'content', { options: IMAGE_FIT_OPTIONS }),
    def('outlineColor', 'color', 'graphicStyle'),
    def('outlineWidth', 'string', 'graphicStyle', { defaultUnit: 'mm' }),
    def('shadowColor', 'color', 'graphicStyle'),
    def('shadowBlur', 'string', 'graphicStyle', { defaultUnit: 'mm' }),
    def('shadowOffsetX', 'string', 'graphicStyle', { defaultUnit: 'mm' }),
    def('shadowOffsetY', 'string', 'graphicStyle', { defaultUnit: 'mm' }),
  ],
  'qrcode-block': [
    def('content', 'string', 'content', { multiline: true, acceptsBinding: true }),
    def('errorCorrection', 'string', 'content', { options: QR_ERROR_CORRECTION_OPTIONS }),
    def('quietZone', 'number', 'content', { min: 0, max: 16 }),
    def('foreground', 'color', 'graphicStyle'),
    def('backgroundColor', 'color', 'graphicStyle'),
  ],
  'shape-block': [
    def('shape', 'string', 'content', { options: SHAPE_OPTIONS }),
    def('fill', 'color', 'graphicStyle'),
    def('stroke', 'color', 'graphicStyle'),
    def('strokeWidth', 'number', 'graphicStyle', { min: 0 }),
    def('strokeStyle', 'string', 'graphicStyle', { options: LINE_STYLE_OPTIONS }),
    def('strokeAlignment', 'string', 'graphicStyle', { options: STROKE_ALIGNMENT_OPTIONS }),
    def('strokeJoin', 'string', 'graphicStyle', { options: STROKE_JOIN_OPTIONS }),
    def('strokeCap', 'string', 'graphicStyle', { options: STROKE_CAP_OPTIONS }),
    def('strokeMiterLimit', 'number', 'graphicStyle', { min: 1 }),
  ],
  'slot-block': [
    def('slot', 'string', 'content', { unremovable: true, minLength: 1, acceptsBinding: false }),
    def('arrange', 'string', 'content', { options: ARRANGE_OPTIONS }),
  ],
  'simple-container-block': [
    def('packaged', 'boolean', 'data', { hidden: true }),
    def('clip', 'boolean', 'container'),
    def('children', 'object[]', 'data', { hidden: true }),
  ],
  'flow-container-block': [
    def('packaged', 'boolean', 'data', { hidden: true }),
    def('clip', 'boolean', 'container'),
    def('children', 'object[]', 'data', { hidden: true }),
    def('direction', 'flowDirection', 'container'),
    def('gap', 'string', 'container', { defaultUnit: 'mm' }),
  ],
  'custom-block': [
    def('source', 'customBlockSource', 'data', { unremovable: true, acceptsBinding: false }),
  ],
  'simple-container-location': [
    def('anchor', 'anchorPosition', 'position', { unremovable: true }),
    def('x', 'string', 'position', { autocomplete: CSS_LENGTH_AUTOCOMPLETE, defaultUnit: 'mm' }),
    def('y', 'string', 'position', { autocomplete: CSS_LENGTH_AUTOCOMPLETE, defaultUnit: 'mm' }),
  ],
  'flow-container-location': [
    def('index', 'number', 'position', { min: 0, unremovable: true }),
    def('align', 'alignPosition', 'position'),
  ],
};

// Custom blocks carry no base geometry in the original schema.
const CUSTOM_BASE_KEYS: readonly string[] = ['name', 'id', 'type', 'additionalFieldDefinition'];

// Map one additional-field definition to a full field definition.
export function additionalFieldToDefinition(a: AdditionalFieldDefinition): CardFieldDefinition {
  return {
    ...a,
    title: a.title ?? humanizeKey(a.key),
    category: a.category ?? 'customFields',
  };
}

// Field definitions for one record type, plus any additional (custom) fields.
// Undefined record types fall back to the base block fields.
export function getFieldDefinitions(
  recordType?: string,
  additional: readonly AdditionalFieldDefinition[] = [],
): CardFieldDefinition[] {
  const type = recordType ?? '';
  const base = type === 'custom-block'
    ? BASE_FIELDS.filter((f) => CUSTOM_BASE_KEYS.includes(f.key))
    : type === 'simple-container-location' || type === 'flow-container-location'
      ? []
      : BASE_FIELDS;
  const fields = [...base, ...(TYPE_FIELDS[type] ?? [])];
  for (const a of additional) {
    if (isNonOverridableFieldKey(a.key)) continue;
    const index = fields.findIndex(field => field.key.toLowerCase() === a.key.toLowerCase());
    if (index < 0) fields.push(additionalFieldToDefinition(a));
    else fields[index] = { ...fields[index], ...a, key: fields[index].key };
  }
  return fields;
}

// Unknown persisted record keys render as readonly strings (original behavior).
export function resolveUnknownFieldDefinitions(
  keys: readonly string[],
  known: readonly CardFieldDefinition[],
): CardFieldDefinition[] {
  const knownKeys = new Set(known.map((f) => f.key));
  return keys
    .filter((key) => !knownKeys.has(key))
    .map((key) => def(key, 'string', 'uncategorized', { readonly: true }));
}

// ===== Default value for a field type (original fallback chain) =====
function cloneValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value)) as unknown;
}

export interface DefaultValueOptions {
  options?: readonly string[];
  min?: number;
}

export function createDefaultValueForType(
  fieldType: PropertyFieldType,
  opts: DefaultValueOptions = {},
): unknown {
  if (fieldType.endsWith('[]')) return [];
  const base: BasePropertyFieldType = fieldType as BasePropertyFieldType;
  switch (base) {
    case 'string':
      return opts.options?.[0] ?? '';
    case 'anchorPosition':
      return 'cc';
    case 'alignPosition':
      return 'start';
    case 'verticalAlignPosition':
      return 'top';
    case 'flowDirection':
      return 'lr';
    case 'number':
      return String(opts.min ?? 0);
    case 'boolean':
      return 'false';
    case 'object':
      return {};
    default:
      return '';
  }
}

export function cloneDefaultValue(value: unknown): unknown {
  return cloneValue(value);
}

// ===== Additional-field validation =====
export const ADDITIONAL_FIELD_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Every native key across all record types is reserved for custom fields.
export const RESERVED_FIELD_KEYS: readonly string[] = Array.from(new Set([
  ...NON_OVERRIDABLE_FIELD_KEYS,
  ...BASE_FIELDS.map((f) => f.key),
  ...Object.values(TYPE_FIELDS).flatMap((fs) => fs.map((f) => f.key)),
]));

export type AdditionalFieldValidationError =
  | 'required'
  | 'invalid'
  | 'duplicate'
  | 'unsupported-field-type';

export type AdditionalFieldValidation =
  | { ok: true }
  | { ok: false; error: AdditionalFieldValidationError };

export function validateAdditionalFieldKey(
  key: string,
  existingKeys: readonly string[] = [],
): AdditionalFieldValidation {
  const trimmed = key.trim();
  if (!trimmed) return { ok: false, error: 'required' };
  if (!ADDITIONAL_FIELD_KEY_PATTERN.test(trimmed)) return { ok: false, error: 'invalid' };
  const lower = trimmed.toLowerCase();
  const taken = [...RESERVED_FIELD_KEYS, ...existingKeys].some((k) => k.toLowerCase() === lower);
  if (taken) return { ok: false, error: 'duplicate' };
  return { ok: true };
}

export function validateAdditionalFieldDefinition(
  definition: Partial<AdditionalFieldDefinition>,
  existingKeys: readonly string[] = [],
): AdditionalFieldValidation {
  if (!definition.key || !definition.fieldType) return { ok: false, error: 'required' };
  if (!BASE_PROPERTY_FIELD_TYPES.includes(definition.fieldType) || (definition.fieldType as string) === 'object') {
    return { ok: false, error: 'unsupported-field-type' };
  }
  return validateAdditionalFieldKey(definition.key, existingKeys);
}

// Persisted definitions are keyed by field name, not an array of materialized controls.
export function parseAdditionalFieldDefinitions(record: unknown): AdditionalFieldDefinition[] {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return [];
  const source = record as Record<string, unknown>;
  const raw = source.additionalFieldDefinition;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const native = getFieldDefinitions(String(source.type ?? ''));
  const out: AdditionalFieldDefinition[] = [];
  const seen = new Set<string>();
  for (const [field, item] of Object.entries(raw)) {
    const id = field.toLowerCase();
    if (seen.has(id) || isNonOverridableFieldKey(field) || !ADDITIONAL_FIELD_KEY_PATTERN.test(field)) continue;
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const d = item as Record<string, unknown>;
    const match = native.find(f => f.key.toLowerCase() === id);
    const fieldType = BASE_PROPERTY_FIELD_TYPES.find(type => type === (d.fieldType ?? match?.fieldType));
    if (!fieldType || fieldType === 'object') continue;
    const entry: AdditionalFieldDefinition = { key: match?.key ?? field, fieldType };
    if (typeof d.title === 'string' && d.title.trim()) entry.title = d.title.trim();
    const category = PROPERTY_CATEGORY_IDS.find(key => key === d.categoryId);
    if (category) entry.category = category;
    for (const key of ['min', 'max', 'minLength', 'maxLength', 'step'] as const) {
      const n = d[key];
      if (typeof n === 'number' && Number.isFinite(n)) entry[key] = n;
    }
    if (typeof d.multiline === 'boolean') entry.multiline = d.multiline;
    if (typeof d.isHidden === 'boolean') entry.hidden = d.isHidden;
    if (typeof d.isReadonly === 'boolean') entry.readonly = d.isReadonly;
    if (typeof d.unremovable === 'boolean') entry.unremovable = d.unremovable;
    if (typeof d.resettable === 'boolean') entry.resettable = d.resettable;
    if (Array.isArray(d.options)) entry.options = d.options.filter((v): v is string => typeof v === 'string');
    if (d.presentation === 'stepper' || d.presentation === 'select') entry.presentation = d.presentation;
    seen.add(id);
    out.push(entry);
  }
  return out;
}
