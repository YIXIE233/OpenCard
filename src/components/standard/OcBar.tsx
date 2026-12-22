import { signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
export interface OcBarProps extends OcViewProps {
  icon?: string; title?: JSX.Element | string;
  iconSlot?: JSX.Element; titleSlot?: JSX.Element; append?: JSX.Element;
}
export function OcBar(props: OcBarProps) {
  const theme = useOcTheme(); const focused = signal(false);
  const hasIcon = () => Boolean(props.icon || props.iconSlot);
  const hasTitle = () => Boolean(props.title || props.titleSlot);
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
    onFocus={() => focused.set(true)} onBlur={() => focused.set(false)}
    focusStyle={{ boxShadow: theme.token('focus-ring') }}
    style={[{
      flexDirection: 'row', alignItems: 'center', minHeight: theme.number('size-md'),
      gap: theme.number('space-xs'), paddingHorizontal: theme.number('space-sm'),
      boxShadow: focused() ? theme.token('focus-ring') : undefined,
    }, props.style]}>
    <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs') }}>
      {hasIcon() ? <View style={{ flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
        {props.iconSlot ?? <OcIcon name={props.icon} />}
      </View> : null}
      {hasTitle() ? <View style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
        {props.titleSlot ?? (typeof props.title === 'string'
          ? <OcText truncate>{props.title}</OcText> : props.title)}
      </View> : null}
    </View>
    {props.append ? <View style={{
      flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end',
      gap: theme.number('space-xs'),
    }}>{props.append}</View> : null}
  </View>;
}
