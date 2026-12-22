import { linkedSignal, PanResponder, pixelRatio, signal, View } from 'nsh';
import type { GestureResponderEvent, KeyEvent, ViewRef, ViewStyle } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcText } from '../base/OcText';
import { AlphaChecker } from './AlphaChecker';
import {
  nextSliderValueOnKey, normalizeSliderValue, sliderPercentage, sliderTickMarks,
  sliderValueAtRatio, snapHairlineCenter, snapToDevicePixel, validSliderTicks,
} from './sliderModel';

// Slider ported from Vue OcSlider. `value` is the NSH name; `modelValue` is
// accepted as an alias and both change callbacks fire on commit.
export interface OcSliderProps extends OcViewProps {
  value?: number;
  modelValue?: number;
  min?: number;
  max?: number;
  step?: number;
  ticks?: readonly number[];
  disabled?: boolean;
  valueText?: string;
  height?: number;
  railHeight?: number;
  railBackground?: string;
  alphaRamp?: string;
  fillBackground?: string;
  thumbStyle?: ViewStyle;
  onPreview?: (value: number) => void;
  onChange?: (value: number) => void;
  onUpdateModelValue?: (value: number) => void;
  onCommit?: (value: number) => void;
  onCancel?: () => void;
}

export function OcSlider(props: OcSliderProps) {
  const theme = useOcTheme();
  const min = () => props.min ?? 0;
  const max = () => props.max ?? 100;
  const step = () => props.step ?? 1;
  const ratio = () => pixelRatio() || 1;
  const normalize = (v: number) => normalizeSliderValue(v, min(), max(), step());
  const external = () => props.value ?? props.modelValue ?? 0;
  const draft = linkedSignal(() => normalize(external()));
  const trackWidth = signal(0);
  const focused = signal(false);
  let dragging = false;
  let trackRef: ViewRef | null = null;
  const validTicks = () => validSliderTicks(props.ticks, min(), max());
  const percentage = () => sliderPercentage(draft(), validTicks(), min(), max());
  const tickMarks = () => sliderTickMarks(validTicks());

  const previewValue = (v: number) => {
    const n = normalize(v);
    if (n === draft()) return;
    draft.set(n);
    props.onPreview?.(n);
  };
  const commitValue = (v: number = draft()) => {
    const n = normalize(v);
    draft.set(n);
    props.onChange?.(n);
    props.onUpdateModelValue?.(n);
    props.onCommit?.(n);
  };
  const updateFromX = (locationX: number) => {
    const w = trackWidth();
    if (w <= 0) return;
    previewValue(sliderValueAtRatio(locationX / w, validTicks(), min(), max()));
  };
  const endDrag = (e: GestureResponderEvent) => {
    if (!dragging) return;
    dragging = false;
    updateFromX(e.locationX);
    commitValue();
  };
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => !props.disabled,
    onMoveShouldSetPanResponder: () => !props.disabled,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      if (props.disabled) return;
      dragging = true;
      trackRef?.focus();
      updateFromX(e.locationX);
    },
    onPanResponderMove: (e) => { if (dragging) updateFromX(e.locationX); },
    onPanResponderEnd: endDrag,
    onPanResponderRelease: endDrag,
    onPanResponderTerminate: () => {
      if (!dragging) return;
      dragging = false;
      draft.set(normalize(external()));
      props.onCancel?.();
    },
  });

  const handleKeyDown = (e: KeyEvent) => {
    if (props.disabled) return;
    const next = nextSliderValueOnKey(draft(), e.key, e.modifiers.shift, min(), max(), step());
    if (next == null) return;
    previewValue(next);
    commitValue();
  };

  const setTrackRef = (node: ViewRef | null) => {
    trackRef = node;
    const externalRef = props.ref;
    if (typeof externalRef === 'function') {
      (externalRef as (n: ViewRef | null) => void)(node);
    }
  };
  const thumbLeft = (): number | `${number}%` => (trackWidth() > 0
    ? snapToDevicePixel((percentage() / 100) * trackWidth(), ratio())
    : `${percentage()}%`);
  const thumbShadow = () => (focused()
    ? `0 0 0 1px ${theme.staticColor('bg-surface')}, ${theme.token('focus-ring')}`
    : theme.token('shadow-sm'));

  return (
    <View
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
      style={[{
        flexDirection: 'row', alignItems: 'center', width: '100%', minWidth: 80,
        height: props.height ?? theme.number('size-md'),
        opacity: props.disabled ? theme.number('opacity-disabled') : 1,
      }, props.style]}
    >
      <View
        {...pan.panHandlers}
        ref={setTrackRef}
        role="adjustable"
        accessibilityLabel={props.accessibilityLabel}
        captureKeys={['left', 'right', 'up', 'down', 'home', 'end', 'pageup', 'pagedown']}
        focusable={!props.disabled}
        disabled={props.disabled}
        accessibilityValue={{ min: min(), max: max(), now: draft(), text: props.valueText || undefined }}
        accessibilityState={{ disabled: props.disabled }}
        tooltip={props.valueText && !props.disabled ? <OcText size="xs">{props.valueText}</OcText> : undefined}
        onLayout={(e) => trackWidth.set(e.bounds.size.width)}
        onKeyDown={handleKeyDown}
        onFocus={() => focused.set(true)}
        onBlur={() => focused.set(false)}
        style={{
          position: 'relative', flex: 1, minWidth: 0, height: '100%', justifyContent: 'center',
          cursor: props.disabled ? 'not-allowed' : 'pointer',
        }}
      >
        <View style={{
          position: 'relative', width: '100%', height: props.railHeight ?? 4,
          borderRadius: theme.number('radius-pill'), overflow: 'hidden',
          backgroundColor: props.railBackground ? undefined : theme.color('border-default'),
          backgroundImage: props.alphaRamp ? undefined : props.railBackground,
        }}>
          {props.alphaRamp && <AlphaChecker color={props.alphaRamp} ramp />}
          <View style={{
            position: 'absolute', top: 0, bottom: 0, left: 0,
            width: `${percentage()}%`, borderRadius: theme.number('radius-pill'),
            backgroundColor: props.fillBackground ?? theme.color('bg-accent'),
          }} />
          <Each of={tickMarks()} key={(tick) => tick.value}>
            {(tick) => (
              <View
                style={{
                  pointerEvents: 'none',
                  position: 'absolute', top: '50%', height: theme.number('space-xs'),
                  left: trackWidth() > 0
                    ? snapHairlineCenter((tick().percentage / 100) * trackWidth(), ratio())
                    : `${tick().percentage}%`,
                  width: trackWidth() > 0 ? hairline() : 1 / ratio(),
                  backgroundColor: tick().percentage <= percentage()
                    ? theme.color('accent-fg') : theme.color('border-strong'),
                  transform: 'translate(-50%, -50%)',
                }}
              />
            )}
          </Each>
        </View>
        <View
          style={[{
            pointerEvents: 'none',
            position: 'absolute', top: '50%', left: thumbLeft(), width: 14, height: 14,
            borderRadius: theme.number('radius-pill'), backgroundColor: theme.color('bg-accent'),
            boxShadow: thumbShadow(), transform: 'translate(-50%, -50%)',
          }, props.thumbStyle]}
        />
      </View>
    </View>
  );
}
