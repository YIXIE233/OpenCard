import type { JSX } from 'nsh';
import { View } from 'nsh';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcSwitch } from '../../components/base/OcSwitch';
import { OcText } from '../../components/base/OcText';
import { OcSelect } from '../../components/standard/OcSelect';
import type { OcSelectOption } from '../../components/standard/OcSelect';
import { useOcTheme } from '../../theme/ThemeProvider';

export interface ExportFieldRowProps {
  label: string;
  hint?: string;
  children?: JSX.Element;
}

export function ExportFieldRow(props: ExportFieldRowProps) {
  const theme = useOcTheme();
  return (
    <View style={{ gap: theme.number('space-2xs'), minWidth: 0 }}>
      <OcText size="sm" tone="muted">{props.label}</OcText>
      {props.children}
      {props.hint ? <OcText size="xs" tone="subtle">{props.hint}</OcText> : null}
    </View>
  );
}

export function ExportSectionTitle(props: { title: string }) {
  const theme = useOcTheme();
  return (
    <View style={{ marginTop: theme.number('space-sm') }}>
      <OcText bold>{props.title}</OcText>
    </View>
  );
}

export interface ExportTextFieldProps {
  label: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  multiline?: boolean;
  hint?: string;
  onChange: (value: string) => void;
}

export function ExportTextField(props: ExportTextFieldProps) {
  return (
    <ExportFieldRow label={props.label} hint={props.hint}>
      <OcFieldInput
        accessibilityLabel={props.label}
        value={props.value}
        placeholder={props.placeholder}
        disabled={props.disabled}
        multiline={props.multiline}
        fullWidth
        onChange={value => props.onChange(value)}
      />
    </ExportFieldRow>
  );
}

export interface ExportNumberFieldProps {
  label: string;
  value: number;
  min?: number;
  suffix?: string;
  disabled?: boolean;
  hint?: string;
  placeholder?: string;
  allowEmpty?: boolean;
  onClear?: () => void;
  onChange: (value: number) => void;
}

export function ExportNumberField(props: ExportNumberFieldProps) {
  const emit = (raw: string) => {
    if (raw.trim() === '') {
      if (props.allowEmpty) props.onClear?.();
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    props.onChange(props.min != null ? Math.max(props.min, parsed) : parsed);
  };
  return (
    <ExportFieldRow label={props.suffix ? props.label + ' (' + props.suffix + ')' : props.label}
      hint={props.hint}>
      <OcFieldInput
        accessibilityLabel={props.label}
        value={String(props.value)}
        placeholder={props.placeholder}
        disabled={props.disabled}
        fullWidth
        onChange={emit}
      />
    </ExportFieldRow>
  );
}

export interface ExportSelectFieldProps {
  label: string;
  value: string;
  options: readonly OcSelectOption[];
  disabled?: boolean;
  hint?: string;
  onChange: (value: string) => void;
}

export function ExportSelectField(props: ExportSelectFieldProps) {
  return (
    <ExportFieldRow label={props.label} hint={props.hint}>
      <OcSelect
        accessibilityLabel={props.label}
        options={props.options}
        modelValue={props.value}
        disabled={props.disabled}
        fullWidth
        onChange={value => props.onChange(value)}
      />
    </ExportFieldRow>
  );
}

export interface ExportSwitchFieldProps {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function ExportSwitchField(props: ExportSwitchFieldProps) {
  return (
    <OcSwitch
      accessibilityLabel={props.label}
      label={props.label}
      checked={props.checked}
      disabled={props.disabled}
      onChange={checked => props.onChange(checked)}
    />
  );
}

export function ExportRow(props: { children?: JSX.Element }) {
  const theme = useOcTheme();
  return (
    <View style={{
      flexDirection: 'row', gap: theme.number('space-md'),
      flexWrap: 'wrap', minWidth: 0,
    }}>
      {props.children}
    </View>
  );
}

export function ExportCell(props: { children?: JSX.Element }) {
  return <View style={{ flex: 1, minWidth: 110 }}>{props.children}</View>;
}
