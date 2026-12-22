import { createAnimatedValue, Easing, effect } from 'nsh';
import type { TextStyle, ViewStyle } from 'nsh';
import { useOcTheme } from './ThemeProvider';

const specs = {
  'oc-switch-thumb-on': 150,
  'oc-switch-thumb-off': 150,
  'selection-frame-enter': 140,
  'selection-handle-enter': 140,
  'card-viewport-status-flash': 1200,
  'card-info-value-highlight': 900,
  'oc-skeleton-shimmer': 1200,
  'settings-focus-pulse': 150,
  'oc-tree-drag-flow': 400,
  'oc-overflow-text-pan': 4000,
  'about-content-enter': 150,
  'welcome-cover-wall-cover-in': 150,
  'welcome-cover-wall-drift': 240000,
} as const;
export type OcMotionName = keyof typeof specs;
export const OcMotion = {
  specs,
  ease: Easing.bezier(0.2, 0, 0, 1),
  marquee: [0, { offset: 0.15, value: 0, easing: Easing.bezier(0.42, 0, 0.58, 1) },
    { offset: 0.85, value: 1 }, 1],
  flash: [0, { offset: 0.2, value: 1 }, { offset: 0.75, value: 1 }, 0],
  selectionScale: [0.7, 1],
  selectionDelay: (handle: number) => 12 * handle,
};

export function useOcMotion() {
  const theme = useOcTheme();
  return {
    ...OcMotion,
    reduced: theme.reduced,
    speed: theme.speed,
    duration: (name: OcMotionName | number) => theme.duration(typeof name === 'number' ? name : specs[name]),
  };
}

export type OcEntryMotion = 'selection-frame-enter' | 'selection-handle-enter' | 'card-viewport-status-flash'
  | 'card-info-value-highlight' | 'settings-focus-pulse' | 'about-content-enter';

/** Replays on a change of the optional source (e.g. a status message or a changed value).
 * Apply the pulse to the outline layer, not to the settings field's contents. */
export function useOcEntryMotion(name: OcEntryMotion, source?: () => unknown, handle = 0) {
  const theme = useOcTheme();
  const motion = useOcMotion();
  const clock = createAnimatedValue(motion.reduced() ? 1 : 0);
  const selection = name === 'selection-handle-enter';
  const status = name === 'card-viewport-status-flash';
  const highlight = name === 'card-info-value-highlight';
  const easing = selection ? Easing.bezier(0.2, 0.8, 0.2, 1) : highlight || name === 'selection-frame-enter'
    ? Easing.bezier(0, 0, 0.58, 1) : motion.ease;
  effect(() => {
    source?.();
    const duration = motion.duration(name);
    clock.set(duration ? 0 : 1);
    if (!duration) return;
    if (status) {
      void clock.keyframes([0, { offset: 0.2, value: 1 }, { offset: 0.75, value: 1 }, 2], { duration, easing });
    } else {
      const delay = selection ? motion.duration(motion.selectionDelay(handle)) : 0;
      void clock.timing(1, { duration, delay, easing });
    }
    return () => clock.set(1);
  });
  const style = (): ViewStyle & TextStyle => {
    if (status) {
      const y = theme.number('space-xs');
      return {
        opacity: motion.reduced() ? 1 : clock.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] }),
        transform: [{ translateY: motion.reduced() ? 0 : clock.mul(-y).add(y) }],
      };
    }
    if (selection) return { opacity: clock, transform: [{ scale: clock.mul(0.3).add(0.7) }] };
    if (highlight) return {
      opacity: clock.mul(-0.66).add(1),
      color: clock.interpolate({ inputRange: [0, 1], outputRange: [theme.staticColor('fg-accent'), theme.staticColor('fg-default')] }),
    };
    if (name === 'settings-focus-pulse') return { opacity: clock, outlineColor: theme.staticColor('accent') };
    if (name === 'about-content-enter') return { opacity: clock, transform: [{ translateY: clock.mul(-6).add(6) }] };
    return { opacity: clock };
  };
  return { progress: clock, style };
}
