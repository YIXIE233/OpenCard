/** Shared setting rows and page plumbing for the settings dialog. */
import { context, linkedSignal, View, windowSize } from 'nsh';
import type { InputRef, JSX, ViewRef } from 'nsh';
import { getLocale } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { useOcEntryMotion } from '../../theme/OcMotion';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcSwitch } from '../../components/base/OcSwitch';
import { OcText } from '../../components/base/OcText';
import { OcCard } from '../../components/standard/OcCard';
import type { OcCardProps } from '../../components/standard/OcCard';
import { OcColorPicker } from '../../components/standard/OcColorPicker';
import { OcSelect } from '../../components/standard/OcSelect';
import type { OcSelectOption } from '../../components/standard/OcSelect';
import { OcSlider } from '../../components/standard/OcSlider';
import type { SettingsPorts, SettingsState } from './model';

export const SettingsRows = context<(key: string, node: ViewRef | null) => void>(() => {});

export interface SettingsPageProps {
  value: SettingsState;
  patch: (patch: Partial<SettingsState>) => void;
  ports?: SettingsPorts;
  /** Setting key currently pulsing after a search jump ('' when idle). */
  focusKey: string;
  scrollTop?: number;
}

/** Bilingual copy for fields that have no locale entry yet. */
export function langText(value: SettingsState, zh: string, en: string): string {
  const lang = value.language === 'system' ? getLocale() : value.language;
  return lang === 'en-US' ? en : zh;
}

export function SectionCard(props: OcCardProps) {
  const theme = useOcTheme();
  return <OcCard {...props} variant="plain">
    <View style={{ gap: theme.number('space-2xs') }}>{props.children}</View>
  </OcCard>;
}

const FIELD_WIDTH = 220;

interface RowProps {
  title: string;
  description?: string;
  /** PagePropertyEditor uses two equal tracks, then stacks them on small windows. */
  propertyGrid?: boolean;
  focusKey?: string;
  rowKey?: string;
  testID?: string;
  children?: JSX.Element;
}

function FocusPulse() {
  const motion = useOcEntryMotion('settings-focus-pulse');
  const theme = useOcTheme();
  return <View testID="settings-focus-pulse" style={[{
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none',
    borderRadius: theme.number('radius-control'), outlineWidth: 2, outlineOffset: 2, outlineColor: theme.staticColor('accent'),
  }, motion.style()]} />;
}

export function SettingRow(props: RowProps) {
  const theme = useOcTheme();
  const register = SettingsRows();
  const focused = () => !!props.rowKey && props.rowKey === props.focusKey;
  const stacked = () => props.propertyGrid && windowSize().width <= 680;
  return (
    <View
      ref={node => { if (props.rowKey) register(props.rowKey, node); }}
      testID={props.testID}
      style={{
        display: props.propertyGrid ? 'grid' : 'flex',
        gridTemplateColumns: props.propertyGrid ? stacked() ? 'minmax(0, 1fr)' : 'minmax(180px, 1fr) minmax(220px, 1fr)' : undefined,
        flexDirection: 'row', alignItems: stacked() ? 'stretch' : 'center', gap: theme.number(stacked() ? 'space-xs' : 'space-lg'),
        minHeight: 54, justifyContent: 'space-between',
        borderRadius: theme.number('radius-control'),
        backgroundColor: 'transparent',
      }}
    >
      {focused() && <FocusPulse />}
      <View style={props.propertyGrid ? { minWidth: 0 } : { flex: 1, minWidth: 0, maxWidth: '46%' }}>
        <OcText size="sm">{props.title}</OcText>
        {props.description ? (
          <View style={{ marginTop: theme.number('space-2xs') }}>
            <OcText size="xs" tone="muted" style={props.propertyGrid ? { lineHeight: theme.number('text-xs') * 1.4 } : undefined}>
              {props.description}
            </OcText>
          </View>
        ) : null}
      </View>
      {props.propertyGrid ? <View style={{ minWidth: 0, flexDirection: 'row', alignItems: 'center',
        justifyContent: stacked() ? 'flex-start' : 'flex-end' }}>{props.children}</View> : props.children}
    </View>
  );
}

export function SwitchRow(props: RowProps & {
  checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void;
}) {
  return (
    <SettingRow {...props}>
      <OcSwitch
        checked={props.checked} disabled={props.disabled}
        accessibilityLabel={props.title} onChange={props.onChange}
      />
    </SettingRow>
  );
}

export function SliderRow(props: RowProps & {
  value: number; min: number; max: number; step?: number;
  ticks?: readonly number[]; valueText?: string; disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <SettingRow {...props}>
      <View style={{ width: FIELD_WIDTH }}>
        <OcSlider
          value={props.value} min={props.min} max={props.max} step={props.step ?? 1}
          ticks={props.ticks} valueText={props.valueText ?? String(props.value)} disabled={props.disabled}
          accessibilityLabel={props.title} onChange={props.onChange}
        />
      </View>
    </SettingRow>
  );
}

export function SelectRow(props: RowProps & {
  options: readonly OcSelectOption[]; modelValue: string; disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <SettingRow {...props}>
      <View style={{ width: FIELD_WIDTH }}>
        <OcSelect
          options={props.options} modelValue={props.modelValue} fullWidth
          disabled={props.disabled} accessibilityLabel={props.title}
          onChange={props.onChange}
        />
      </View>
    </SettingRow>
  );
}

export function TextRow(props: RowProps & {
  value: string; placeholder?: string; mono?: boolean; disabled?: boolean;
  onChange: (value: string) => void;
  onSubmit?: () => void; commitOnBlur?: boolean;
}) {
  const theme = useOcTheme();
  const draft = linkedSignal(() => props.value);
  let input: InputRef | null = null;
  const commit = () => {
    if (!props.commitOnBlur || draft() === props.value) return;
    props.onChange(draft());
    draft.set(props.value);
  };
  return (
    <SettingRow {...props}>
      <View style={{ width: FIELD_WIDTH, maxWidth: props.propertyGrid ? '100%' : undefined }}>
        <OcFieldInput
          ref={node => { input = node; }}
          testID={props.propertyGrid && props.rowKey ? 'settings-input-' + props.rowKey : undefined}
          style={props.propertyGrid ? {
            placeholderColor: theme.staticColor('fg-muted'), lineHeight: theme.number('text-base') * 1.4,
            transitionProperty: 'border-color', transitionDuration: theme.duration(theme.number('duration-quick')),
            transitionTimingFunction: 'cubic-bezier(0.2, 0, 0, 1)',
          } : undefined}
          value={props.commitOnBlur ? draft() : props.value} placeholder={props.placeholder} mono={props.mono}
          disabled={props.disabled} fullWidth accessibilityLabel={props.title}
          captureKeys={props.commitOnBlur ? ['escape'] : undefined}
          onKeyDown={event => {
            if (!props.commitOnBlur || event.isComposing || event.key !== 'Escape') return;
            draft.set(props.value);
            input?.blur();
          }}
          onBlur={commit} onSubmit={() => { commit(); props.onSubmit?.(); }}
          onChange={s => props.commitOnBlur ? draft.set(s) : props.onChange(s)}
        />
      </View>
    </SettingRow>
  );
}

export function ColorRow(props: RowProps & {
  value: string; label?: string; disabled?: boolean; onChange: (value: string) => void;
}) {
  return (
    <SettingRow {...props}>
      <View style={{ width: FIELD_WIDTH }}>
        <OcColorPicker
          variant="field" allowAlpha={false} value={props.value} label={props.label ?? props.title}
          disabled={props.disabled} accessibilityLabel={props.label ?? props.title}
          onChange={props.onChange}
        />
      </View>
    </SettingRow>
  );
}

/** One-line stack used between cards on a settings page. */
export function PageStack(props: { children?: JSX.Element }) {
  const theme = useOcTheme();
  return (
    <View style={{ flexDirection: 'column', gap: theme.number('space-lg'), minWidth: 0 }}>
      {props.children}
    </View>
  );
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return value.toFixed(unit === 0 ? 0 : 1) + ' ' + units[unit];
}
