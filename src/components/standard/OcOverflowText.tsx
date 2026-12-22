import { cleanup, createAnimatedValue, effect, signal, Text, View } from 'nsh';
import type { ViewRef, ViewStyle } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { useOcMotion } from '../../theme/OcMotion';
import type { OcViewProps } from '../base/control';
import { useOcTooltip } from './OcTooltipHost';
let overflowId = 0;
export interface OcOverflowTextProps extends OcViewProps {
  text: string; active?: boolean; align?: 'left' | 'right';
  tooltipGroup?: string;
  contentStyle?: ViewStyle; // applied to inner text (subset of Vue Record<string,string>)
}
export function OcOverflowText(props: OcOverflowTextProps) {
  const theme = useOcTheme(); const motion = useOcMotion();
  const hovered = signal(false); const dist = signal(0);
  const pan = createAnimatedValue(0);
  const tips = useOcTooltip();
  const id = 'oc-overflow-' + ++overflowId;
  let anchor: ViewRef | null = null;
  const enter = () => {
    hovered.set(true);
    if (dist() > 0) tips?.controller.enter({
      id, groupId: props.tooltipGroup, overflowText: props.text, overlayRootId: tips.root,
    }, performance.now(), () => anchor);
  };
  const leave = () => {
    hovered.set(false);
    if (tips?.controller.machine.snapshot.target?.id === id) tips.controller.leave();
  };
  cleanup(() => tips?.controller.unregisterAnchor(id));
  let viewportW = 0; let contentW = 0;
  const measure = () => { dist.set(Math.max(0, contentW - viewportW)); };
  const scrolling = () => dist() > 0 && (props.active || hovered());
  effect(() => {
    pan.set(0);
    if (!scrolling() || motion.reduced()) return;
    const ms = motion.duration('oc-overflow-text-pan');
    if (!ms) return;
    // marquee keyframes: hold-start, sweep, hold-end (OcMotion.marquee)
    void pan.keyframes(motion.marquee, { duration: ms, iterations: 'infinite', direction: 'alternate' });
    return () => pan.set(0);
  });
  const tx = () => pan.interpolate({ inputRange: [0, 1], outputRange: [0, -dist()] });
  const tooltip = () => dist() > 0
    ? <Text style={{ color: theme.color('fg-default'), fontSize: theme.number('text-sm') }}>
      {props.text}
    </Text>
    : undefined;
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel ?? props.text}
    ref={node => { anchor = node; if (typeof props.ref === 'function') props.ref(node); }}
    tooltip={tips ? undefined : tooltip()} onMouseEnter={enter} onMouseLeave={leave}
    onLayout={e => { viewportW = e.bounds.size.width; measure(); }}
    style={[{
      flexDirection: 'row', minWidth: 0, overflow: 'hidden',
    }, props.style]}>
    <View onLayout={e => { contentW = e.bounds.size.width; measure(); }}
      style={[{ minWidth: '100%', flexShrink: 0, transform: [{ translateX: scrolling() ? tx() : 0 }] }, props.contentStyle]}>
      <Text style={{ textAlign: props.align === 'right' ? 'right' : 'left', numberOfLines: 1,
        color: theme.color('fg-default'), fontFamily: theme.token('font-sans'), fontSize: theme.number('text-base') }}>{props.text}</Text>
    </View>
  </View>;
}
