import { createAnimatedValue, effect, Easing, lifecycle, View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { useOcMotion } from '../../theme/OcMotion';
import type { OcViewProps } from './control';

const widths = { sm: 3, md: 4, lg: 5, xl: 6 };
export interface OcSkeletonProps extends OcViewProps {
  width?: keyof typeof widths | number;
  height?: 'sm' | 'md' | number;
  visible?: boolean;
}
export function OcSkeleton(props: OcSkeletonProps) {
  const theme = useOcTheme();
  const motion = useOcMotion();
  const phase = createAnimatedValue(0);
  const width = () => typeof props.width === 'number' ? props.width : widths[props.width ?? 'md'] * theme.number('size-lg');
  const height = () => typeof props.height === 'number' ? props.height : theme.number(props.height === 'md'
    ? 'space-md' : 'space-sm');
  effect(() => {
    phase.set(0);
    const duration = motion.duration('oc-skeleton-shimmer');
    if (duration && props.visible !== false && lifecycle() !== 'background') {
      void phase.keyframes([0, 1], { duration, easing: Easing.linear, iterations: 'infinite' });
      return () => phase.set(0);
    }
  });
  return <View testID={props.testID} ref={props.ref} style={[{
    display: props.visible === false ? 'none' : 'flex', flexShrink: 0, width: width(), height: height(),
    borderRadius: theme.number('radius-pill'), overflow: 'hidden', backgroundColor: theme.color('fg-muted', 0.18),
    pointerEvents: 'none',
  }, props.style]}>
    {motion.reduced() ? null : <View style={{
      position: 'absolute', width: width(), height: height(),
      backgroundImage: `linear-gradient(90deg, transparent, ${theme.staticColor('fg-default', 0.12)}, transparent)`,
      transform: [{ translateX: phase.mul(width() * 2).sub(width()) }],
    }} />}
  </View>;
}
