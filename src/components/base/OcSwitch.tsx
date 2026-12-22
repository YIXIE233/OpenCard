import { computed, effect, signal, View } from 'nsh';
import { bezier } from '../../theme/colors';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { useOcMotion } from '../../theme/OcMotion';
import type { OcViewProps } from './control';
import { OcText } from './OcText';

export interface OcSwitchProps extends OcViewProps {
  checked?: boolean;
  disabled?: boolean;
  label?: string;
  onChange?: (checked: boolean) => void;
}

// A real 6pt radius, not a scaled circle. The leading edge moves first.
export function switchThumb(checked: boolean, phase: number) {
  const early = phase <= 0.45;
  const t = bezier(early ? phase / 0.45 : (phase - 0.45) / 0.55);
  return {
    width: 12 + 6 * (early ? t : 1 - t),
    x: checked ? (early ? 0 : 14 * t) : early ? 14 - 6 * t : 8 * (1 - t),
  };
}

export function OcSwitch(props: OcSwitchProps) {
  const theme = useOcTheme();
  const motion = useOcMotion();
  const focus = signal(false);
  let checked = !!props.checked;
  const phase = signal(1);
  const hovered = signal(false);
  const thumb = computed(() => switchThumb(!!props.checked, motion.reduced() ? 1 : phase()));
  effect(() => {
    const next = !!props.checked;
    const ms = motion.duration(next ? 'oc-switch-thumb-on' : 'oc-switch-thumb-off');
    const animate = next !== checked && ms > 0;
    checked = next;
    if (!animate) {
      let stale = false;
      queueMicrotask(() => { if (!stale) phase.set(1); });
      return () => { stale = true; };
    }
    const start = performance.now();
    let raf = 0;
    const step = () => {
      const elapsed = performance.now() - start;
      phase.set(Math.min(1, elapsed / ms));
      if (elapsed < ms) raf = requestAnimationFrame(step);
    };
    let stale = false;
    queueMicrotask(() => { if (!stale) step(); });
    return () => { stale = true; cancelAnimationFrame(raf); };
  });
  return <View
    testID={props.testID} ref={props.ref} role="switch" accessibilityLabel={props.accessibilityLabel ?? props.label}
    accessibilityState={{ checked: !!props.checked, disabled: !!props.disabled }}
    disabled={props.disabled} focusable={!props.disabled} onPress={() => props.onChange?.(!props.checked)}
    onFocus={() => focus.set(true)} onBlur={() => focus.set(false)}
    onMouseEnter={() => hovered.set(true)} onMouseLeave={() => hovered.set(false)}
    style={[{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'),
      opacity: props.disabled ? theme.number('opacity-disabled') : 1 }, props.style]}
  >
    <View style={{
      width: 32, height: 18, borderRadius: theme.number('radius-pill'), borderWidth: hairline(),
      borderColor: theme.color(props.checked ? 'bg-accent' : hovered() ? 'border-strong' : 'border-default'),
      boxShadow: focus() ? theme.token('focus-ring') : undefined,
      backgroundColor: theme.color(props.checked ? 'bg-accent' : 'bg-input'),
    }}>
      <View style={{ position: 'absolute', left: 2, top: 2, height: 12, width: thumb().width, borderRadius: 6,
        transform: [{ translateX: thumb().x }], boxShadow: theme.token('shadow-sm'),
        backgroundColor: theme.color(props.checked ? 'accent-fg' : 'fg-muted') }} />
    </View>
    {props.label ? <OcText>{props.label}</OcText> : null}
  </View>;
}
