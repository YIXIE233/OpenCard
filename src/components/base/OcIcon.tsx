import { Canvas, Path2D } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcColor, OcToken } from '../../theme/ThemeProvider';
import type { OcViewProps } from './control';
import { iconPaths } from './iconPaths';

export type OcIconSize = 'sm' | 'md' | 'lg' | 'action' | 'display';
export type IconToken = keyof typeof iconPaths;
export type IconTone = Extract<OcToken, `icon-${string}`> extends `icon-${infer Tone}` ? Tone : never;
export interface OcIconProps extends OcViewProps {
  name?: IconToken;
  path?: string;
  size?: OcIconSize | number;
  tone?: IconTone;
  color?: OcColor;
}
export function OcIcon(props: OcIconProps) {
  const theme = useOcTheme();
  const size = () => typeof props.size === 'number' ? props.size
    : theme.number(`icon-size-${props.size === 'action' ? 'md' : props.size ?? 'md'}`);
  const path = () => props.path ?? iconPaths[props.name ?? 'mdiFileOutline'] ?? iconPaths.mdiFileOutline;
  return <Canvas
    testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
    style={[{ width: size(), height: size(), flexShrink: 0 }, props.style]}
    draw={(cx) => {
      cx.save();
      cx.scale(size() / 24, size() / 24);
      cx.beginPath();
      cx.rect(0, 0, 24, 24);
      cx.clip();
      cx.fillStyle = props.color ?? theme.color(`icon-${props.tone ?? 'default'}`);
      cx.fill(new Path2D(path()));
      cx.restore();
    }}
  />;
}
