import { Scroll, View } from 'nsh';
import type { JSX, ViewProps } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcGlassSurface } from './OcGlassSurface';
import type { OcViewProps } from './control';

type Spacing = 'none' | '1' | '2' | '3' | '4' | '5' | '6' | '8' | '2xs' | 'xs' | 'sm' | 'md' | 'lg';
const spaces = { '1': '2xs', '2': 'xs', '3': 'sm', '4': 'md', '5': 'lg', '6': 'lg',
  '2xs': '2xs', xs: 'xs', sm: 'sm', md: 'md', lg: 'lg' } as const;
export interface OcPanelProps extends OcViewProps {
  gap?: Spacing;
  padding?: Spacing;
  align?: 'start' | 'center' | 'end' | 'stretch';
  tone?: 'base' | 'surface' | 'raised' | 'glass' | 'accent' | 'transparent';
  border?: 'none' | 'default' | 'muted' | 'strong' | 'accent';
  radius?: 'none' | 'sm' | 'md' | 'lg';
  shadow?: 'none' | 'sm' | 'md' | 'lg';
  fill?: boolean;
  overflow?: 'visible' | 'hidden' | 'auto' | 'scroll';
  glassIntensity?: number;
  children?: JSX.Element;
}
export function OcPanel(props: OcPanelProps) {
  const theme = useOcTheme();
  const spacing = (s: Spacing) => s === 'none' ? 0 : s === '8' ? 2 * theme.number('space-lg')
    : theme.number(`space-${spaces[s]}`);
  const radius = () => props.radius === 'none' ? 0
    : theme.number(props.radius === 'lg' ? 'radius-surface' : 'radius-control');
  const style = (): ViewProps['style'] => [{
    minWidth: 0, minHeight: 0, gap: spacing(props.gap ?? 'none'), padding: spacing(props.padding ?? '3'),
    alignItems: props.align === 'start' ? 'flex-start' : props.align === 'end' ? 'flex-end' : props.align ?? 'stretch',
    borderRadius: radius(),
    borderWidth: props.border === 'none' ? 0 : hairline(),
    borderColor: theme.color(`border-${props.border === 'none' ? 'default' : props.border ?? 'default'}`),
    boxShadow: !props.shadow || props.shadow === 'none' ? undefined : theme.token(`shadow-${props.shadow}`),
    width: props.fill ? '100%' : undefined, height: props.fill ? '100%' : undefined,
    overflow: props.overflow === 'hidden' ? 'hidden' : 'visible',
  }, props.style];
  const bg = () => props.tone === 'transparent' || props.tone === 'glass' ? 'transparent'
    : theme.color(`bg-${props.tone ?? 'surface'}`);
  const content = () => props.overflow === 'auto' || props.overflow === 'scroll'
    ? <Scroll style={{ flexShrink: 1 }} contentStyle={{ gap: spacing(props.gap ?? 'none') }}>{props.children}</Scroll>
    : props.children;
  return <>
    {props.tone === 'glass' ? <OcGlassSurface radius={radius()} intensity={props.glassIntensity}
      testID={props.testID} ref={props.ref} accessibilityLabel={props.accessibilityLabel} style={style()}>
      {content()}
    </OcGlassSurface> : <View testID={props.testID} ref={props.ref} accessibilityLabel={props.accessibilityLabel}
      style={[{ backgroundColor: bg() }, style()]}>{content()}</View>}
  </>;
}
