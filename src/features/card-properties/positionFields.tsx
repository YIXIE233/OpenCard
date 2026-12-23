import { t } from '../../foundation/i18n';
import { OcFieldFrame } from '../../components/base/OcFieldFrame';
import { OcOptionGroup } from '../../components/standard/OcOptionGroup';
import type { OcOption } from '../../components/standard/OcOptionGroup';
import type { BasePropertyFieldType } from './types';

export interface PositionFieldProps {
  value: string;
  disabled?: boolean;
  onCommit: (value: string) => void;
}

const POSITION_TYPES: readonly BasePropertyFieldType[] = [
  'anchorPosition', 'alignPosition', 'verticalAlignPosition', 'flowDirection',
];

export function isPositionFieldType(fieldType: string): boolean {
  return (POSITION_TYPES as readonly string[]).includes(fieldType);
}

// 3x3 anchor grid, row-major: lt ct rt / lc cc rc / lb cb rb.
const ANCHOR_OPTIONS: readonly OcOption[] = [
  { value: 'lt', get label() { return t('editorUi.position.lt'); }, icon: 'mdiArrowTopLeftThin' },
  { value: 'ct', get label() { return t('editorUi.position.ct'); }, icon: 'mdiArrowUpThin' },
  { value: 'rt', get label() { return t('editorUi.position.rt'); }, icon: 'mdiArrowTopRightThin' },
  { value: 'lc', get label() { return t('editorUi.position.lc'); }, icon: 'mdiArrowLeftThin' },
  { value: 'cc', get label() { return t('editorUi.position.cc'); }, icon: 'mdiCircleMedium' },
  { value: 'rc', get label() { return t('editorUi.position.rc'); }, icon: 'mdiArrowRightThin' },
  { value: 'lb', get label() { return t('editorUi.position.lb'); }, icon: 'mdiArrowBottomLeftThin' },
  { value: 'cb', get label() { return t('editorUi.position.cb'); }, icon: 'mdiArrowDownThin' },
  { value: 'rb', get label() { return t('editorUi.position.rb'); }, icon: 'mdiArrowBottomRightThin' },
];

export function normalizeAnchorValue(value: unknown): string {
  const v = typeof value === 'string' ? value : '';
  return ANCHOR_OPTIONS.some((o) => o.value === v) ? v : 'cc';
}

export function AnchorField(props: PositionFieldProps) {
  return (
    <OcFieldFrame wrap fullWidth disabled={props.disabled}>
      <OcOptionGroup
        options={ANCHOR_OPTIONS}
        style={{ width: 96, height: 96, alignSelf: 'center' }}
        value={normalizeAnchorValue(props.value)}
        columns={3}
        square
        fill
        iconOnly
        disabled={props.disabled}
        onChange={(v) => props.onCommit(v)}
      />
    </OcFieldFrame>
  );
}

const ALIGN_OPTIONS: readonly OcOption[] = [
  { value: 'start', get label() { return t('editorUi.position.start'); }, icon: 'mdiFormatAlignLeft' },
  { value: 'center', get label() { return t('editorUi.position.center'); }, icon: 'mdiFormatAlignCenter' },
  { value: 'end', get label() { return t('editorUi.position.end'); }, icon: 'mdiFormatAlignRight' },
  { value: 'justify', get label() { return t('editorUi.position.justify'); }, icon: 'mdiFormatAlignJustify' },
];

export function normalizeAlignValue(value: unknown): string {
  const v = typeof value === 'string' ? value : '';
  return ALIGN_OPTIONS.some((o) => o.value === v) ? v : 'start';
}

export function AlignField(props: PositionFieldProps) {
  return (
    <OcFieldFrame fullWidth disabled={props.disabled}>
      <OcOptionGroup
        options={ALIGN_OPTIONS}
        value={normalizeAlignValue(props.value)}
        columns={4}
        square
        fill
        iconOnly
        disabled={props.disabled}
        onChange={(v) => props.onCommit(v)}
      />
    </OcFieldFrame>
  );
}

const VERTICAL_ALIGN_OPTIONS: readonly OcOption[] = [
  { value: 'top', get label() { return t('editorUi.position.top'); }, icon: 'mdiFormatVerticalAlignTop' },
  { value: 'center', get label() { return t('editorUi.position.center'); }, icon: 'mdiFormatVerticalAlignCenter' },
  { value: 'bottom', get label() { return t('editorUi.position.bottom'); }, icon: 'mdiFormatVerticalAlignBottom' },
];

export function normalizeVerticalAlignValue(value: unknown): string {
  const v = typeof value === 'string' ? value : '';
  return VERTICAL_ALIGN_OPTIONS.some((o) => o.value === v) ? v : 'top';
}

export function VerticalAlignField(props: PositionFieldProps) {
  return (
    <OcFieldFrame fullWidth disabled={props.disabled}>
      <OcOptionGroup
        options={VERTICAL_ALIGN_OPTIONS}
        value={normalizeVerticalAlignValue(props.value)}
        columns={3}
        square
        fill
        iconOnly
        disabled={props.disabled}
        onChange={(v) => props.onCommit(v)}
      />
    </OcFieldFrame>
  );
}

const FLOW_OPTIONS: readonly OcOption[] = [
  { value: 'lr', get label() { return t('editorUi.position.lr'); }, icon: 'mdiArrowRight' },
  { value: 'rl', get label() { return t('editorUi.position.rl'); }, icon: 'mdiArrowLeft' },
  { value: 'tb', get label() { return t('editorUi.position.tb'); }, icon: 'mdiArrowDown' },
  { value: 'bt', get label() { return t('editorUi.position.bt'); }, icon: 'mdiArrowUp' },
];

export function normalizeFlowValue(value: unknown): string {
  const v = typeof value === 'string' ? value : '';
  return FLOW_OPTIONS.some((o) => o.value === v) ? v : 'lr';
}

export function FlowField(props: PositionFieldProps) {
  return (
    <OcFieldFrame fullWidth disabled={props.disabled}>
      <OcOptionGroup
        options={FLOW_OPTIONS}
        value={normalizeFlowValue(props.value)}
        columns={4}
        square
        fill
        iconOnly
        disabled={props.disabled}
        onChange={(v) => props.onCommit(v)}
      />
    </OcFieldFrame>
  );
}

// Dispatch helper shared by controls.tsx.
export function PositionField(
  props: PositionFieldProps & { fieldType: BasePropertyFieldType },
) {
  if (props.fieldType === 'anchorPosition') return <AnchorField {...props} />;
  if (props.fieldType === 'alignPosition') return <AlignField {...props} />;
  if (props.fieldType === 'verticalAlignPosition') return <VerticalAlignField {...props} />;
  return <FlowField {...props} />;
}
