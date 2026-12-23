import { ShaderEffect, View, platform, shadersAvailable } from 'nsh';
import type { JSX, ViewProps } from 'nsh';
import { resolveGlassIntensity } from '../../foundation/theme';
import { useOcTheme } from '../../theme/ThemeProvider';

export interface OcGlassSurfaceProps {
  intensity?: number;
  radius?: number;
  style?: ViewProps['style'];
  testID?: string;
  accessibilityLabel?: string;
  ref?: ViewProps['ref'];
  children?: JSX.Element;
}

export const glassShader = `
struct Uniforms { sigma: f32, saturation: f32, tint: vec4f, radius: f32 }
fn linear(c: vec3f) -> vec3f {
  return select(c / 12.92, pow((c + vec3f(0.055)) / 1.055, vec3f(2.4)), c > vec3f(0.04045));
}
fn srgb(c: vec3f) -> vec3f {
  return select(c * 12.92, 1.055 * pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.4)) - vec3f(0.055), c > vec3f(0.0031308));
}
fn shade(uv: vec2f) -> vec4f {
  var premul = vec3f(0.0);
  var total = 0.0;
  var weights = 0.0;
  for (var i = 0; i < 16; i++) {
    let r = sqrt((f32(i) + 0.5) / 16.0) * 3.0;
    let a = f32(i) * 2.39996323;
    let delta = vec2f(cos(a), sin(a)) * r * uniforms.sigma / max(nsh.size, vec2f(1.0));
    let first = sample_backdrop(uv + delta);
    let second = sample_backdrop(uv - delta);
    let w = exp(-0.5 * r * r);
    premul += (linear(first.rgb) * first.a + linear(second.rgb) * second.a) * w;
    total += (first.a + second.a) * w;
    weights += 2.0 * w;
  }
  let blurred = select(vec3f(0.0), premul / max(total, 0.00001), total > 0.0);
  let luma = dot(blurred, vec3f(0.2126, 0.7152, 0.0722));
  let vivid = vec3f(luma) + (blurred - vec3f(luma)) * uniforms.saturation;
  let under = total / weights * (1.0 - uniforms.tint.a);
  let opacity = under + uniforms.tint.a;
  let combined = (srgb(vivid) * under + uniforms.tint.rgb * uniforms.tint.a) / max(opacity, 0.00001);
  let extent = nsh.size * 0.5;
  let radius = min(uniforms.radius, min(extent.x, extent.y));
  let q = abs(uv * nsh.size - extent) - (extent - vec2f(radius));
  let edge = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - radius;
  let alpha = 1.0 - smoothstep(-0.5 / nsh.scale, 0.5 / nsh.scale, edge);
  return vec4f(combined, alpha * opacity);
}`;

export function OcGlassSurface(props: OcGlassSurfaceProps) {
  const theme = useOcTheme();
  const glass = () => {
    const g = props.intensity == null ? theme.glass() : resolveGlassIntensity(props.intensity);
    return { blur: g.blurPx, opacity: g.opacityPercent / 100, saturation: g.saturationPercent / 100 };
  };
  const linux = platform.os === 'linux';
  const useShader = () => shadersAvailable() && (linux || platform.os === 'macos');
  const layer = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, pointerEvents: 'none' } as const;
  return <View testID={props.testID} ref={props.ref} accessibilityLabel={props.accessibilityLabel}
    style={[{ position: 'relative', overflow: 'hidden', borderRadius: props.radius ?? theme.number('radius-surface') },
      props.style]}>
    {glass().blur && useShader()
      ? <ShaderEffect source={glassShader} maxSampleOffset={Math.ceil(3 * glass().blur)}
          uniforms={{ sigma: glass().blur, saturation: glass().saturation, tint: theme.color('bg-surface', glass().opacity),
            radius: props.radius ?? theme.number('radius-surface') }} style={layer}>
          <View style={{ flex: 1, backgroundColor: theme.color('bg-surface', glass().opacity) }} />
        </ShaderEffect>
      : <View style={{
          ...layer, backgroundColor: theme.color('bg-surface', glass().opacity),
          backdropFilter: linux || !glass().blur ? undefined : `blur(${glass().blur}px)`,
          borderRadius: props.radius ?? theme.number('radius-surface'),
        }} />}
    {props.children}
  </View>;
}
