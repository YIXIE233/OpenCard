import { Shader, shadersAvailable, View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';

export const checkerShader = `
struct Uniforms { ink: vec4f, shade: vec4f, tile: f32, ramp: f32 }
fn shade(uv: vec2f) -> vec4f {
  let cell = max(1.0, round(uniforms.tile * nsh.scale * 0.5));
  let grid = vec2u(floor(uv * nsh.size * nsh.scale / cell));
  let odd = f32((grid.x + grid.y) & 1u);
  let fg = uniforms.shade;
  let a = fg.a * mix(1.0, uv.x, uniforms.ramp);
  let b = odd * uniforms.ink.a * (1.0 - a);
  let rgb = fg.rgb * a + uniforms.ink.rgb * b;
  return vec4f(rgb / max(a + b, 0.00001), a + b);
}
`;

export function AlphaChecker(props: { color: string; ramp?: boolean; tile?: number }) {
  const theme = useOcTheme();
  const layer = { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, pointerEvents: 'none' } as const;
  if (!shadersAvailable()) return <View style={{
    ...layer, backgroundColor: props.ramp ? undefined : props.color,
    backgroundImage: props.ramp ? `linear-gradient(to right, transparent, ${props.color})` : undefined,
  }} />;
  return <Shader source={checkerShader} style={layer} uniforms={{
    ink: theme.color('fg-default', 0.14), shade: props.color, tile: props.tile ?? 8, ramp: props.ramp ? 1 : 0,
  }} />;
}
