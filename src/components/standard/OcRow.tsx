import { signal, View } from 'nsh';
import type { JSX, ViewProps } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcText } from '../base/OcText';
export interface OcRowProps extends OcViewProps {
  as?: 'div' | 'button'; subtitle?: string;
  active?: boolean; selected?: boolean; disabled?: boolean;
  role?: ViewProps['role']; accessibilityState?: ViewProps['accessibilityState'];
  onPress?: ViewProps['onPress']; onPressDown?: ViewProps['onPressDown']; onPressUp?: ViewProps['onPressUp'];
  onTouchStart?: ViewProps['onTouchStart'];
  onMouseEnter?: ViewProps['onMouseEnter']; onMouseLeave?: ViewProps['onMouseLeave'];
  onMouseMove?: ViewProps['onMouseMove']; onKeyDown?: ViewProps['onKeyDown'];
  onFocus?: ViewProps['onFocus']; onBlur?: ViewProps['onBlur']; onLayout?: ViewProps['onLayout'];
  focusable?: boolean; tooltip?: ViewProps['tooltip'];
  captureKeys?: ViewProps['captureKeys'];
  leading?: JSX.Element; title?: JSX.Element; subtitleSlot?: JSX.Element; append?: JSX.Element;
  children?: JSX.Element;
}
export function OcRow(props: OcRowProps) {
  const theme = useOcTheme(); const hovered = signal(false); const focused = signal(false);
  const highlighted = () => !props.disabled && (hovered() || focused() || props.active);
  const bg = () => props.selected ? theme.color('bg-selected') : highlighted() ? theme.color('bg-hover') : 'transparent';
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
    role={props.role ?? (props.as === 'button' ? 'button' : 'row')}
    accessibilityState={props.accessibilityState ?? { selected: props.selected, disabled: props.disabled }}
    disabled={props.disabled} focusable={props.focusable} tooltip={props.tooltip} captureKeys={props.captureKeys}
    onPress={props.onPress} onPressDown={props.onPressDown} onPressUp={props.onPressUp} onTouchStart={props.onTouchStart}
    onMouseMove={props.onMouseMove} onKeyDown={props.onKeyDown} onLayout={props.onLayout}
    onMouseEnter={e => { hovered.set(true); props.onMouseEnter?.(e); }}
    onMouseLeave={e => { hovered.set(false); props.onMouseLeave?.(e); }}
    onFocus={() => { focused.set(true); props.onFocus?.(); }}
    onBlur={() => { focused.set(false); props.onBlur?.(); }}
    style={[{
      flexDirection: 'row', width: '100%', minHeight: theme.number('size-md'), alignItems: 'center',
      gap: theme.number('space-xs'), paddingHorizontal: theme.number('space-sm'),
      borderRadius: theme.number('radius-control'), backgroundColor: bg(),
      opacity: props.disabled ? theme.number('opacity-disabled') : 1,
    }, props.style]}>
    {props.leading ? <View style={{
      flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
    }}>{props.leading}</View> : null}
    <View style={{ flex: 1, minWidth: 0, flexDirection: 'column', justifyContent: 'center' }}>
      <View style={{ minWidth: 0, overflow: 'hidden' }}>{props.title ?? props.children}</View>
      {(props.subtitle || props.subtitleSlot) ? <View style={{ minWidth: 0, overflow: 'hidden' }}>
        {props.subtitleSlot ?? <OcText truncate tone="muted" size="sm">{props.subtitle}</OcText>}
      </View> : null}
    </View>
    {props.append ? <View style={{
      flexShrink: 0, minWidth: 0, flexDirection: 'row', alignItems: 'center',
      gap: theme.number('space-2xs'),
    }}>{props.append}</View> : null}
  </View>;
}
