import { PanResponder, signal, View } from 'nsh';
import type { GestureResponderEvent, KeyEvent } from 'nsh';
import type { HsvaColor } from '../../foundation/colorModel';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcFieldFrame } from '../base/OcFieldFrame';
import { OcFieldInput } from '../base/OcFieldInput';
import type { OcViewProps } from '../base/control';
import { OcText } from '../base/OcText';
import {
  alphaRailBackground, buildChannelFields, buildSliderChannels, COLOR_PICKER_PRESETS, opaqueHex,
} from './colorPickerModel';
import type {
  ColorChannelField, ColorChannelKey, ColorInputMode, ColorSliderKey,
} from './colorPickerModel';
import { OcOptionGroup } from './OcOptionGroup';
import { OcSlider } from './OcSlider';
import { AlphaChecker } from './AlphaChecker';

export type {
  ColorChannelField, ColorChannelKey, ColorInputMode, ColorSliderField, ColorSliderKey,
} from './colorPickerModel';

// Presentational color panel ported from Vue OcColorPanel. The picker owns
// color math; the panel reports saturation ratios, slider previews and
// committed raw channel text back through callbacks.
export interface OcColorPanelProps extends OcViewProps {
  hsva: HsvaColor;
  inputMode?: ColorInputMode;
  allowAlpha?: boolean;
  displayColor: string;
  presets?: readonly string[];
  label?: string;
  disabled?: boolean;
  onSaturationDrag?: (ratioX: number, ratioY: number) => void;
  onSaturationDragEnd?: () => void;
  onDragCancel?: () => void;
  onSaturationKeyDown?: (e: { key: string; shiftKey: boolean }) => void;
  onEscape?: () => void;
  onModeChange?: (mode: ColorInputMode) => void;
  onChannelPreview?: (key: ColorSliderKey, value: number) => void;
  onSliderCommit?: () => void;
  onChannelInput?: (key: ColorChannelKey, raw: string) => void;
  onPreset?: (color: string) => void;
  onPresetHover?: (color: string | null) => void;
}

interface ChannelFieldProps {
  field: ColorChannelField;
  disabled?: boolean;
  onCommit: (key: ColorChannelKey, raw: string) => void;
}

function ChannelField(props: ChannelFieldProps) {
  const theme = useOcTheme();
  const draft = signal<string | null>(null);
  const commit = () => {
    const raw = draft();
    if (raw === null) return;
    draft.set(null);
    props.onCommit(props.field.key, raw);
  };
  return (
    <OcFieldFrame
      size="md"
      fullWidth
      disabled={props.disabled}
      prefix={(
        <OcText tone="muted" size="xs" style={{ paddingLeft: theme.number('space-2xs') }}>
          {props.field.label}
        </OcText>
      )}
    >
      <OcFieldInput
        variant="plain"
        size="md"
        value={draft() ?? String(props.field.value)}
        disabled={props.disabled}
        keyboardType={props.field.type === 'number' ? 'numeric' : undefined}
        maxLength={props.field.maxLength}
        accessibilityLabel={props.field.ariaLabel}
        onChange={draft.set}
        onBlur={commit}
        onSubmit={commit}
        style={{ textAlign: 'right', paddingHorizontal: theme.number('space-2xs') }}
      />
    </OcFieldFrame>
  );
}

interface SliderRowProps {
  label: string;
  ariaLabel: string;
  value: number;
  max: number;
  railBackground: string;
  alphaRamp?: string;
  disabled?: boolean;
  onPreview: (value: number) => void;
  onCommit: () => void;
  onCancel?: () => void;
}

function SliderRow(props: SliderRowProps) {
  const theme = useOcTheme();
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center',
      gap: theme.number('space-2xs'), minWidth: 0,
    }}>
      <View style={{ width: theme.number('size-sm'), alignItems: 'center' }}>
        <OcText tone="muted" size="xs">{props.label}</OcText>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <OcSlider
          value={props.value}
          min={0}
          max={props.max}
          step={1}
          disabled={props.disabled}
          accessibilityLabel={props.ariaLabel}
          height={theme.number('color-channel-handle-height')}
          railHeight={theme.number('color-channel-track-height')}
          railBackground={props.railBackground}
          alphaRamp={props.alphaRamp}
          fillBackground="transparent"
          thumbStyle={{
            width: theme.number('color-channel-handle-width'),
            height: theme.number('color-channel-handle-height'),
            borderWidth: theme.number('color-channel-handle-border-width'),
            borderColor: theme.token('color-channel-handle-border-color'),
            backgroundColor: 'transparent',
            boxShadow: theme.token('color-channel-handle-shadow'),
          }}
          onPreview={props.onPreview}
          onCommit={props.onCommit}
          onCancel={props.onCancel}
        />
      </View>
    </View>
  );
}

const MODE_OPTIONS = [
  { value: 'hex', label: 'HEX' },
  { value: 'rgb', label: 'RGB' },
  { value: 'hsv', label: 'HSV' },
] as const;

export function OcColorPanel(props: OcColorPanelProps) {
  const theme = useOcTheme();
  const size = signal({ width: 0, height: 0 });
  const planeFocused = signal(false);
  let planeDragging = false;
  const mode = () => props.inputMode ?? 'hex';
  const allowAlpha = () => props.allowAlpha ?? true;
  const presets = () => props.presets ?? COLOR_PICKER_PRESETS;
  const sliders = () => buildSliderChannels(mode(), props.hsva);
  const fields = () => buildChannelFields(mode(), props.hsva, allowAlpha());

  const updateSaturation = (e: GestureResponderEvent) => {
    const { width, height } = size();
    if (width <= 0 || height <= 0 || props.disabled) return;
    props.onSaturationDrag?.(e.locationX / width, e.locationY / height);
  };
  const endPlaneDrag = () => {
    if (!planeDragging) return;
    planeDragging = false;
    props.onSaturationDragEnd?.();
  };
  const planePan = PanResponder.create({
    onStartShouldSetPanResponder: () => !props.disabled,
    onMoveShouldSetPanResponder: () => !props.disabled,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => { planeDragging = true; updateSaturation(e); },
    onPanResponderMove: (e) => { if (planeDragging) updateSaturation(e); },
    onPanResponderEnd: endPlaneDrag,
    onPanResponderRelease: endPlaneDrag,
    onPanResponderTerminate: () => {
      if (!planeDragging) return;
      planeDragging = false;
      props.onDragCancel?.();
    },
  });

  const handlePlaneKeyDown = (e: KeyEvent) => {
    if (e.key === 'Escape') { props.onEscape?.(); return; }
    props.onSaturationKeyDown?.({ key: e.key, shiftKey: e.modifiers.shift });
  };
  const handleRootKeyDown = (e: KeyEvent) => {
    if (e.key === 'Escape') props.onEscape?.();
  };

  return (
    <View
      testID={props.testID}
      ref={props.ref}
      role="dialog"
      accessibilityLabel={props.accessibilityLabel ?? props.label ?? 'Choose color'}
      onKeyDown={handleRootKeyDown}
      style={[{
        width: 264, padding: theme.number('space-sm'), gap: theme.number('space-xs'),
        backgroundColor: theme.color('bg-surface'), borderWidth: hairline(),
        borderColor: theme.color('border-default'),
        borderRadius: theme.number('radius-surface'),
        boxShadow: theme.token('shadow-lg'),
        opacity: props.disabled ? theme.number('opacity-disabled') : 1,
      }, props.style]}
    >
      {mode() === 'hex' ? (
        <View
          {...planePan.panHandlers}
          role="adjustable"
          focusable={!props.disabled}
          disabled={props.disabled}
          accessibilityLabel="Saturation and brightness"
          captureKeys={['up', 'down', 'left', 'right', 'shift+up', 'shift+down', 'shift+left', 'shift+right']}
          accessibilityValue={{
            text: `${Math.round(props.hsva.saturation * 100)}%, ${Math.round(props.hsva.value * 100)}%`,
          }}
          onLayout={(e) => size.set(e.bounds.size)}
          onKeyDown={handlePlaneKeyDown}
          onFocus={() => planeFocused.set(true)}
          onBlur={() => planeFocused.set(false)}
          style={{
            position: 'relative', height: theme.number('color-picker-plane-height'),
            borderRadius: theme.number('radius-control'), overflow: 'hidden', cursor: 'crosshair',
            backgroundColor: `hsl(${props.hsva.hue} 100% 50%)`,
            backgroundImage: 'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
            boxShadow: planeFocused() ? theme.token('focus-ring') : undefined,
          }}
        >
          <View
            style={{
              pointerEvents: 'none', position: 'absolute', width: 10, height: 10,
              left: `${props.hsva.saturation * 100}%`, top: `${(1 - props.hsva.value) * 100}%`,
              borderWidth: theme.number('color-channel-handle-border-width'),
              borderColor: theme.token('color-channel-handle-border-color'),
              borderRadius: theme.number('radius-pill'),
              boxShadow: theme.token('color-channel-handle-shadow'),
              transform: 'translate(-50%, -50%)',
            }}
          />
        </View>
      ) : null}
      <View style={{ gap: theme.number('space-2xs') }}>
        <Each of={sliders()} key={(slider) => slider.key}>
          {(slider) => (
            <SliderRow
              label={slider().label}
              ariaLabel={slider().ariaLabel}
              value={slider().value}
              max={slider().max}
              railBackground={slider().railBackground}
              disabled={props.disabled}
              onPreview={(v) => props.onChannelPreview?.(slider().key, v)}
              onCommit={() => props.onSliderCommit?.()}
              onCancel={props.onDragCancel}
            />
          )}
        </Each>
        {allowAlpha() ? (
          <SliderRow
            label="A"
            ariaLabel="Alpha"
            value={Math.round(props.hsva.alpha * 100)}
            max={100}
            railBackground={alphaRailBackground(props.hsva)}
            alphaRamp={opaqueHex(props.hsva)}
            disabled={props.disabled}
            onPreview={(v) => props.onChannelPreview?.('alpha', v)}
            onCommit={() => props.onSliderCommit?.()}
            onCancel={props.onDragCancel}
          />
        ) : null}
      </View>
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'), minWidth: 0,
      }}>
        <View style={{
          width: theme.number('size-md'), height: theme.number('size-md'), flexShrink: 0,
          borderRadius: theme.number('radius-control'), overflow: 'hidden',
          boxShadow: `inset 0 0 0 1px ${theme.staticColor('border-strong', 0.55)}`,
        }}><AlphaChecker color={props.displayColor} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <OcOptionGroup
            value={mode()}
            options={MODE_OPTIONS}
            appearance="sliding-outline"
            semantics="radio"
            size="sm"
            fill
            disabled={props.disabled}
            accessibilityLabel="Color input mode"
            onChange={(v) => props.onModeChange?.(v as ColorInputMode)}
          />
        </View>
      </View>
      <View style={{
        flexDirection: 'row', gap: theme.number('space-2xs'), minWidth: 0,
      }}>
        <Each of={fields()} key={(field) => field.key}>
          {(field) => (
            <View style={{ flex: 1, minWidth: 0 }}>
              <ChannelField
                field={field()}
                disabled={props.disabled}
                onCommit={(key, raw) => props.onChannelInput?.(key, raw)}
              />
            </View>
          )}
        </Each>
      </View>
      <View style={{ flexDirection: 'row', gap: theme.number('space-2xs') }}>
        <Each of={presets()}>
          {(preset) => (
            <View
              role="button"
              focusable={!props.disabled}
              disabled={props.disabled}
              accessibilityLabel={preset()}
              tooltip={<OcText size="xs">{preset()}</OcText>}
              onMouseEnter={() => props.onPresetHover?.(preset())}
              onMouseLeave={() => props.onPresetHover?.(null)}
              onPress={() => props.onPreset?.(preset())}
              style={{
                flex: 1, aspectRatio: 1, borderWidth: hairline(),
                borderColor: theme.color('border-default'), borderRadius: 2,
                backgroundColor: preset(),
                boxShadow: preset() === props.displayColor
                  ? `0 0 0 1px ${theme.staticColor('bg-surface')}, 0 0 0 2px ${theme.staticColor('bg-accent')}`
                  : undefined,
              }}
            />
          )}
        </Each>
      </View>
    </View>
  );
}
