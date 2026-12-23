import { cleanup, linkedSignal, PanResponder, signal, View } from 'nsh';
import type { GestureResponderEvent, JSX, KeyEvent, ViewRef } from 'nsh';
import type { TooltipStateMachine } from '../../foundation/tooltipState';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';

export type OcResizeOrientation = 'horizontal' | 'vertical';
export type OcResizeDirection = 'normal' | 'reverse';
export type OcResizeHandleChange = {
  value: number; delta: number; kind: 'pointer' | 'keyboard';
  gesture?: GestureResponderEvent; keyEvent?: KeyEvent;
};
export type OcResizeHandleEvent = { value: number; kind: 'pointer' | 'keyboard' };

export interface OcResizeHandleProps extends OcViewProps {
  minimum: number; maximum: number; value: number; label: string; tooltip?: string;
  orientation?: OcResizeOrientation;
  appearance?: 'grip' | 'gradient' | 'invisible';
  direction?: OcResizeDirection; step?: number; unitsPerPixel?: number; disabled?: boolean;
  onUpdateValue?: (value: number) => void;
  onResize?: (change: OcResizeHandleChange) => void;
  onResizeStart?: (e: OcResizeHandleEvent) => void;
  onResizeEnd?: (e: OcResizeHandleEvent) => void;
  onResizeCancel?: (e: OcResizeHandleEvent) => void;
  /** Foundation tooltip machine; when absent the native tooltip bubble is used. */
  tooltipMachine?: TooltipStateMachine; tooltipTargetId?: string;
  children?: JSX.Element;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

export function OcResizeHandle(props: OcResizeHandleProps) {
  const theme = useOcTheme();
  const vertical = () => props.orientation === 'vertical';
  const sign = () => props.direction === 'reverse' ? -1 : 1;
  const lo = () => Math.min(props.minimum, props.maximum);
  const hi = () => Math.max(props.minimum, props.maximum);
  const normalize = (v: number) => clamp(Number.isFinite(v) ? v : lo(), lo(), hi());
  const current = linkedSignal(() => normalize(props.value));
  const resizing = signal(false);
  const hovered = signal(false);
  const focused = signal(false);
  let node: ViewRef | null = null;
  let startValue = normalize(props.value);
  let dragging = false;
  let keyboard = false;
  let startX = 0;
  let startY = 0;

  const emitValue = (v: number, kind: 'pointer' | 'keyboard', extra?: Partial<OcResizeHandleChange>) => {
    const value = normalize(v);
    const delta = value - startValue;
    current.set(value);
    props.onUpdateValue?.(value);
    props.onResize?.({ value, delta, kind, ...extra });
  };
  const begin = (kind: 'pointer' | 'keyboard') => {
    startValue = normalize(props.value);
    current.set(startValue);
    dragging = true; resizing.set(true);
    keyboard = kind === 'keyboard';
    props.onResizeStart?.({ value: startValue, kind });
  };
  const finish = (kind: 'pointer' | 'keyboard', cancelled: boolean) => {
    if (!dragging) return;
    if (cancelled) {
      current.set(startValue);
      props.onUpdateValue?.(startValue);
      props.onResizeCancel?.({ value: startValue, kind });
    } else {
      props.onResizeEnd?.({ value: current(), kind });
    }
    dragging = false; resizing.set(false);
  };
  cleanup(() => { dragging = false; });

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => !props.disabled,
    onMoveShouldSetPanResponder: () => !props.disabled,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e: GestureResponderEvent) => {
      if (props.disabled) return;
      begin('pointer');
      startX = e.pageX; startY = e.pageY;
      node?.focus();
    },
    onPanResponderMove: (e: GestureResponderEvent) => {
      if (!dragging || props.disabled) return;
      const travel = vertical() ? e.pageX - startX : e.pageY - startY;
      emitValue(startValue + travel * sign() * (props.unitsPerPixel ?? 1), 'pointer', { gesture: e });
    },
    onPanResponderRelease: () => finish('pointer', false),
    onPanResponderEnd: () => finish('pointer', false),
    onPanResponderTerminate: () => finish('pointer', true),
  });
  const onKeyDown = (e: KeyEvent) => {
    if (props.disabled) return;
    const machine = props.tooltipMachine;
    if (e.key === 'Escape') {
      if (dragging) finish('keyboard', true);
      machine?.escape();
      return;
    }
    const step = props.step ?? 16;
    const inc = vertical() ? 'ArrowRight' : 'ArrowDown';
    const dec = vertical() ? 'ArrowLeft' : 'ArrowUp';
    let delta = 0;
    if (e.key === inc) delta = step * sign();
    else if (e.key === dec) delta = -step * sign();
    else if (e.key === 'Home') delta = lo() - current();
    else if (e.key === 'End') delta = hi() - current();
    else return;
    if (!dragging) begin('keyboard');
    emitValue(current() + delta, 'keyboard', { keyEvent: e });
  };

  const tooltipText = () => props.tooltip ?? props.label;
  const bubble = (
    <View style={{
      backgroundColor: theme.color('bg-raised'), borderWidth: hairline(),
      borderColor: theme.color('border-default'), borderRadius: theme.number('radius-control'),
      boxShadow: theme.token('shadow-lg'), paddingHorizontal: theme.number('space-sm'),
      paddingVertical: theme.number('space-xs'), maxWidth: 320,
    }}>
      <OcText size="sm">{tooltipText()}</OcText>
    </View>
  );
  const machine = () => props.tooltipMachine;
  const targetFor = () => ({
    id: props.tooltipTargetId ?? props.label,
    declaredText: tooltipText(),
    placement: vertical() ? 'right' as const : 'top' as const,
  });

  const tone = () => resizing() || focused() || hovered() ? 'border-accent' : 'border-muted';
  const gripColor = () => theme.color(tone());
  // The sidebar clips half of the centered CSS stroke. Preserve fractional pixel coverage at non-integer DPI.
  const halfStroke = () => parseFloat(theme.token('border-width')) / 2;
  const coverage = () => vertical() ? Math.min(1, halfStroke() / hairline()) : 1;
  const fade = (end: boolean) => {
    const direction = vertical() ? 'bottom' : 'right';
    const clear = theme.staticColor(tone(), 0);
    const ink = theme.staticColor(tone(), coverage());
    return 'linear-gradient(to ' + direction + ', ' + (end ? ink + ', ' + clear : clear + ', ' + ink) + ')';
  };

  return (
    <View
      ref={(n: ViewRef | null) => {
        node = n;
        const r = props.ref as unknown;
        if (typeof r === 'function') (r as (v: ViewRef | null) => void)(n);
      }}
      testID={props.testID} role="adjustable"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityDescription={tooltipText()}
      accessibilityValue={{ min: lo(), max: hi(), now: current() }}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled} focusable={!props.disabled}
      captureKeys={['escape', 'up', 'down', 'left', 'right', 'home', 'end']}
      tooltip={machine() ? undefined : bubble}
      onMouseEnter={() => {
        hovered.set(true);
        const m = machine(); if (m) m.pointerEnter(targetFor(), performance.now());
      }}
      onMouseLeave={() => {
        hovered.set(false);
        const m = machine(); if (m) m.pointerLeave(performance.now());
      }}
      onFocus={() => { focused.set(true); machine()?.focus(targetFor(), undefined, performance.now()); }}
      onBlur={() => { focused.set(false); machine()?.escape(); }}
      onKeyDown={onKeyDown}
      onKeyUp={() => { if (dragging && keyboard) finish('keyboard', false); }}
      {...pan.panHandlers}
      style={[{
        alignItems: 'center', justifyContent: 'center',
        width: vertical() ? theme.number('space-sm') : '100%',
        height: vertical() ? '100%' : theme.number('space-sm'),
        minWidth: 0, minHeight: 0,
        opacity: props.disabled ? theme.number('opacity-disabled')
          : props.appearance === 'invisible' ? 0 : 1,
      }, props.style]}
    >
      {props.appearance === 'gradient' && <View style={[{ pointerEvents: 'none' }, vertical()
        ? { position: 'absolute', top: theme.number('space-md'), right: 0, bottom: 0, width: Math.max(hairline(), halfStroke()) }
        : { width: '100%', height: hairline(), flexDirection: 'row' }]}>
        <View style={{ flexBasis: 4 * theme.number('space-lg'), flexShrink: 1, backgroundImage: fade(false) }} />
        <View style={{ flex: 1, backgroundColor: theme.color(tone(), coverage()) }} />
        <View style={{ flexBasis: 4 * theme.number('space-lg'), flexShrink: 1, backgroundImage: fade(true) }} />
      </View>}
      {props.appearance === 'grip' || !props.appearance ? (
        <View style={{
          width: vertical() ? theme.number('space-2xs') : theme.number('size-md'),
          height: vertical() ? theme.number('size-md') : theme.number('space-2xs'),
          borderRadius: theme.number('radius-pill'),
          backgroundColor: gripColor(), borderWidth: hairline(), borderColor: gripColor(),
        }} />
      ) : null}
      {props.children}
    </View>
  );
}
