import { View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcKey } from './OcKey';
export interface OcShortcutProps extends OcViewProps { parts: readonly string[]; decorative?: boolean }
export function OcShortcut(props: OcShortcutProps) {
  const theme = useOcTheme();
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
    accessibilityElementsHidden={props.decorative || undefined}
    style={[{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs') }]}>
    {props.parts.map(part => <OcKey>{part}</OcKey>)}
  </View>;
}
