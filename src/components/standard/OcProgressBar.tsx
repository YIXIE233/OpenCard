import { View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcText } from '../base/OcText';

// Read-only progress bar ported from Vue OcProgressBar.
export interface OcProgressBarProps extends OcViewProps {
  value: number;
  max: number | null;
  text?: string;
  variant?: 'default' | 'thin';
}

export function OcProgressBar(props: OcProgressBarProps) {
  const theme = useOcTheme();
  const thin = () => props.variant === 'thin';
  const pct = () => (props.max == null || props.max <= 0
    ? 0
    : Math.min(100, Math.max(0, (props.value / props.max) * 100)));
  const height = () => theme.number(thin() ? 'space-2xs' : 'size-sm');
  const shadow = () => (thin()
    ? `0 0 2px ${theme.staticColor('bg-surface')}, 0 1px 2px ${theme.staticColor('bg-surface')}`
    : undefined);
  return (
    <View
      testID={props.testID}
      ref={props.ref}
      role="progressbar"
      accessibilityLabel={props.accessibilityLabel ?? props.text}
      accessibilityValue={{
        min: 0, max: props.max ?? undefined, now: props.value, text: props.text || undefined,
      }}
      style={[{ minWidth: 0, justifyContent: 'center' }, props.style]}
    >
      <View style={{
        height: height(), width: '100%', overflow: 'hidden',
        borderRadius: theme.number('radius-pill'), backgroundColor: theme.color('bg-raised'),
      }}>
        <View style={{
          position: 'absolute', top: 0, bottom: 0, left: 0,
          width: `${pct()}%`, backgroundColor: theme.color('bg-accent'),
        }} />
      </View>
      {props.text ? (
        <View
          style={{
            pointerEvents: 'none', position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
            alignItems: 'center', justifyContent: 'center',
          }}
        >
          <OcText size="xs" style={{ textShadow: shadow() }}>{props.text}</OcText>
        </View>
      ) : null}
    </View>
  );
}
