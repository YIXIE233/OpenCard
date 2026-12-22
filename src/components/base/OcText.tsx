import { split, Text } from 'nsh';
import type { TextProps } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcColor } from '../../theme/ThemeProvider';

export type OcTextTone = 'default' | 'muted' | 'subtle' | 'accent' | 'success' | 'warning' | 'danger' | 'disabled';
export type OcTextSize = 'xs' | 'sm' | 'base' | 'md' | 'lg' | 'xl';
export interface OcTextProps extends TextProps {
  tone?: OcTextTone;
  size?: OcTextSize;
  mono?: boolean;
  numeric?: boolean;
  bold?: boolean;
  truncate?: boolean;
  color?: OcColor;
}

export function OcText(props: OcTextProps) {
  const theme = useOcTheme();
  const [, forwarded] = split(props, ['tone', 'size', 'mono', 'numeric', 'bold', 'truncate', 'color', 'style', 'children']);
  const size = () => props.size === 'md' ? 'base' : props.size ?? 'base';
  return (
    <Text
      {...forwarded}
      style={[{
        color: props.color ?? theme.color(`fg-${props.tone ?? 'default'}`),
        fontSize: theme.number(`text-${size()}`),
        fontFamily: props.numeric ? 'OpenCard Numeric' : theme.token(props.mono ? 'font-mono' : 'font-sans'),
        fontWeight: props.bold ? '600' : undefined,
        numberOfLines: props.truncate ? 1 : undefined,
      }, props.style]}
    >
      {props.children}
    </Text>
  );
}
