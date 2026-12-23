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
  { value: 'lt', label: 'Left Top', icon: 'mdiArrowTopLeftThin' },
  { value: 'ct', label: 'Center Top', icon: 'mdiArrowUpThin' },
  { value: 'rt', label: 'Right Top', icon: 'mdiArrowTopRightThin' },
  { value: 'lc', label: 'Left Center', icon: 'mdiArrowLeftThin' },
  { value: 'cc', label: 'Center', icon: 'mdiCircleMedium' },
  { value: 'rc', label: 'Right Center', icon: 'mdiArrowRightThin' },
  { value: 'lb', label: 'Left Bottom', icon: 'mdiArrowBottomLeftThin' },
  { value: 'cb', label: 'Center Bottom', icon: 'mdiArrowDownThin' },
  { value: 'rb', label: 'Right Bottom', icon: 'mdiArrowBottomRightThin' },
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
  { value: 'start', label: 'Start', icon: 'mdiFormatAlignLeft' },
  { value: 'center', label: 'Center', icon: 'mdiFormatAlignCenter' },
  { value: 'end', label: 'End', icon: 'mdiFormatAlignRight' },
  { value: 'justify', label: 'Justify', icon: 'mdiFormatAlignJustify' },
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
  { value: 'top', label: 'Top', icon: 'mdiFormatVerticalAlignTop' },
  { value: 'center', label: 'Center', icon: 'mdiFormatVerticalAlignCenter' },
  { value: 'bottom', label: 'Bottom', icon: 'mdiFormatVerticalAlignBottom' },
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
  { value: 'lr', label: 'Left to Right', icon: 'mdiArrowRight' },
  { value: 'rl', label: 'Right to Left', icon: 'mdiArrowLeft' },
  { value: 'tb', label: 'Top to Bottom', icon: 'mdiArrowDown' },
  { value: 'bt', label: 'Bottom to Top', icon: 'mdiArrowUp' },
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
