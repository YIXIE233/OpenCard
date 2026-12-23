import type { JSX } from 'nsh';

// ===== Record types =====
// The eight persisted card block types (PARITY_INVENTORY §2.1 / §4.1).
export const CARD_BLOCK_TYPES = [
  'text-block',
  'image-block',
  'qrcode-block',
  'shape-block',
  'slot-block',
  'simple-container-block',
  'flow-container-block',
  'custom-block',
] as const;
export type CardBlockType = (typeof CARD_BLOCK_TYPES)[number];

// Records the inspector can also be pointed at (container locations and the
// document/face/instance records reuse the same property editor in the original).
export type CardPropertyRecordType =
  | CardBlockType
  | 'simple-container-location'
  | 'flow-container-location'
  | 'card-document'
  | 'card-face'
  | 'card-instance';

// ===== Categories (exactly 15, original schema order) =====
export const PROPERTY_CATEGORY_IDS = [
  'general',
  'content',
  'size',
  'container',
  'position',
  'transform',
  'layer',
  'textStyle',
  'textLayout',
  'surface',
  'graphicStyle',
  'customFields',
  'advanced',
  'data',
  'uncategorized',
] as const;
export type PropertyCategoryId = (typeof PROPERTY_CATEGORY_IDS)[number];

// ===== Field types =====
export type BasePropertyFieldType =
  | 'string'
  | 'richText'
  | 'filePath'
  | 'imageSource'
  | 'fontFamily'
  | 'customBlockSource'
  | 'anchorPosition'
  | 'alignPosition'
  | 'verticalAlignPosition'
  | 'flowDirection'
  | 'number'
  | 'boolean'
  | 'color'
  | 'object';
export const BASE_PROPERTY_FIELD_TYPES: readonly BasePropertyFieldType[] = [
  'string',
  'richText',
  'filePath',
  'imageSource',
  'fontFamily',
  'customBlockSource',
  'anchorPosition',
  'alignPosition',
  'verticalAlignPosition',
  'flowDirection',
  'number',
  'boolean',
  'color',
  'object',
];
// Each "[]" is one array layer; runtime strips one layer at a time.
export type PropertyFieldType = BasePropertyFieldType | `${BasePropertyFieldType}[]${string}`;

export type BindingScopeKind = 'dictionary' | 'project' | 'data' | (string & {});

export type FieldPresentation = 'input' | 'select' | 'stepper' | 'option-group' | 'slider';

// ===== Field definition (schema side, mirrors EditorPropertyDefinition) =====
export interface CardFieldDefinition {
  key: string;
  title: string;
  fieldType: PropertyFieldType;
  category: PropertyCategoryId;
  order?: number;
  defaultValue?: unknown;
  options?: readonly string[];
  optionLabels?: Readonly<Record<string, string>>;
  presentation?: FieldPresentation;
  multiline?: boolean;
  placeholder?: string;
  autocomplete?: readonly string[];
  defaultUnit?: string;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  allowRemote?: boolean;
  allowAlpha?: boolean;
  filter?: string;
  objectType?: string;
  icon?: string;
  readonly?: boolean;
  hidden?: boolean;
  unremovable?: boolean;
  resettable?: boolean;
  acceptsBinding?: boolean;
  bindingScopes?: readonly BindingScopeKind[];
  displayFieldKey?: string;
  nonOverridable?: boolean;
}

// ===== Tri-state value + inheritance origin =====
// 'absent'        -> key missing on this record, value inherited (reset target)
// 'explicit-null' -> stored null, inheritance cleared, schema default applies
// 'present'       -> own value stored on this record
export type FieldTriState = 'absent' | 'explicit-null' | 'present';
export type FieldOrigin = 'inherited' | 'overridden' | 'null-cleared' | 'default' | 'mixed';

// Three-address provenance of one evaluated field (FINAL_ARCHITECTURE §2.2/§3.4).
export interface ReadAt {
  // Resource/instance/block the effective value was read from ('schema-default' when none).
  readOrigin: string;
  // Record key an edit will be written to.
  writeTarget: string;
  // Resource scope of the read ('data', 'dictionary', 'project', ...).
  resourceScope: string;
  spanId?: string;
}

export interface SourceOption {
  value: string;
  label: string;
  detail?: string;
}

// Narrow read-only projection for one field row. The host owns evaluation
// (inheritance, defaults, ReadAt); the inspector only renders and emits intents.
export interface CardFieldProjection {
  definition: CardFieldDefinition;
  value: unknown;
  triState: FieldTriState;
  origin: FieldOrigin;
  valueState?: 'unset' | 'value' | 'mixed';
  readAt?: ReadAt;
  inheritedValue?: unknown;
  inheritedFrom?: string;
  invalid?: boolean;
  // Picker entries for filePath / imageSource / fontFamily / customBlockSource.
  sourceOptions?: readonly SourceOption[];
}

// ===== Additional (custom) fields =====
export interface AdditionalFieldDefinition {
  readonly?: boolean;
  hidden?: boolean;
  unremovable?: boolean;
  resettable?: boolean;
  key: string;
  title?: string;
  // 'object' is not an allowed additional-field type (schema contract).
  fieldType: Exclude<BasePropertyFieldType, 'object'>;
  category?: PropertyCategoryId;
  options?: readonly string[];
  optionLabels?: Readonly<Record<string, string>>;
  presentation?: FieldPresentation;
  multiline?: boolean;
  placeholder?: string;
  autocomplete?: readonly string[];
  defaultUnit?: string;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  allowRemote?: boolean;
  allowAlpha?: boolean;
  defaultValue?: unknown;
}

// ===== Binding completion candidates ({{...}}) =====
export interface BindingCandidate {
  label: string;
  detail?: string;
  insert: string;
  scope?: BindingScopeKind;
}

// ===== Rich text slot (injected by the host composition) =====
export interface RichTextSlotProps {
  fieldKey: string;
  title: string;
  value: string;
  disabled?: boolean;
  onSave: (value: string) => void;
  onCancel: () => void;
}
export type RichTextSlot = (props: RichTextSlotProps) => JSX.Element;

// ===== Structured intents (TSX -> host, FINAL_ARCHITECTURE lane 2) =====
export type CardPropertyIntent =
  | { type: 'jump-to-source'; key: string; fieldKey: string; readAt: ReadAt }
  | { type: 'set-value'; key: string; fieldKey: string; value: unknown }
  | { type: 'reset-value'; key: string; fieldKey: string }
  | { type: 'preview-value'; key: string; fieldKey: string; value: unknown }
  | { type: 'cancel-preview'; key: string; fieldKey: string }
  | { type: 'add-field'; key: string; fieldKey: string }
  | { type: 'remove-field'; key: string; fieldKey: string }
  | { type: 'add-custom-field'; key: string; definition: AdditionalFieldDefinition }
  | { type: 'set-additional-field-definition'; key: string; fieldKey: string; definition: AdditionalFieldDefinition }
  | { type: 'remove-custom-field'; key: string; fieldKey: string }
  | { type: 'request-resource-picker'; key: string; fieldKey: string; kind: 'file' | 'image' | 'font' | 'custom-block'; index?: number };

export interface CardPropertyLabels {
  inherited?: string;
  overridden?: string;
  nullCleared?: string;
  mixed?: string;
  reset?: string;
  addField?: string;
  removeField?: string;
  browse?: string;
  empty?: string;
}

export interface CardPropertiesProps {
  testID?: string;
  title?: string;
  recordKey?: string;
  recordType?: string;
  fields: readonly CardFieldProjection[];
  // Fields the category "+" action may add (already-absent optional fields).
  addableFields?: readonly CardFieldDefinition[];
  bindingCandidates?: readonly BindingCandidate[];
  richTextSlot?: RichTextSlot;
  sortMode?: 'category' | 'alphabetical';
  compact?: boolean;
  deleteMode?: boolean;
  editDefinition?: (field: CardFieldProjection) => void;
  showHidden?: boolean;
  // Show the ReadAt source line under field labels (default true when present).
  showReadAt?: boolean;
  disabled?: boolean;
  collapsedCategories?: readonly PropertyCategoryId[];
  labels?: CardPropertyLabels;
  onIntent: (intent: CardPropertyIntent) => void;
}
