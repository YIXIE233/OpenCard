import { View } from 'nsh';
import type { JSX } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcText } from '../base/OcText';
export interface OcKeyProps extends OcViewProps { children?: JSX.Element }
export function OcKey(props: OcKeyProps) {
  const theme = useOcTheme();
  const h = () => theme.number('inline-key-height');
  const shadow = () => [
    `inset 0 ${hairline()}px 0 ${theme.staticColor('inline-key-highlight')}`,
    `inset 0 ${-hairline()}px 0 ${theme.staticColor('inline-key-lowlight')}`,
    `0 ${theme.number('inline-key-shadow-offset')}px 0 ${theme.staticColor('border-strong')}`,
    theme.token('shadow-sm'),
  ].join(', ');
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref} style={[{
    minWidth: h(), minHeight: h(), paddingHorizontal: theme.number('inline-key-padding-inline'),
    alignItems: 'center', justifyContent: 'center', borderWidth: hairline(),
    borderColor: theme.color('border-default'), borderRadius: theme.number('radius-control'),
    backgroundColor: theme.color('bg-surface'), boxShadow: shadow(),
    transform: [{ translateY: -hairline() }],
  }, props.style]}>
    {typeof props.children === 'string' ? <OcText mono size="sm">{props.children}</OcText> : props.children}
  </View>;
}
