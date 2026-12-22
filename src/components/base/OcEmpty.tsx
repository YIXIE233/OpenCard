import { View } from 'nsh';
import type { JSX } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from './control';
import { OcIcon } from './OcIcon';
import { OcText } from './OcText';

export interface OcEmptyProps extends OcViewProps {
  tone?: 'dim' | 'muted' | 'subtle';
  size?: 'body' | 'small' | 'caption';
  align?: 'center' | 'start' | 'left';
  inset?: 'none' | 'compact' | 'comfortable';
  fill?: boolean;
  icon?: string;
  label?: string;
  children?: JSX.Element;
}

export function OcEmpty(props: OcEmptyProps) {
  const theme = useOcTheme();
  const inset = () => props.inset === 'none' ? 0 : theme.number(props.inset === 'compact' ? 'space-sm' : 'space-lg');
  return <View ref={props.ref} testID={props.testID} accessibilityLabel={props.accessibilityLabel}
    style={[{ width: '100%', flex: props.fill ? 1 : undefined, gap: theme.number('space-sm'), padding: inset(),
      alignItems: props.align && props.align !== 'center' ? 'flex-start' : 'center', justifyContent: 'center' }, props.style]}>
    {props.icon && <OcIcon name={props.icon} size="display" tone="muted" />}
    <OcText tone={props.tone === 'subtle' ? 'subtle' : 'muted'} size={props.size && props.size !== 'body' ? 'sm' : 'base'}>
      {props.children ?? props.label}
    </OcText>
  </View>;
}
