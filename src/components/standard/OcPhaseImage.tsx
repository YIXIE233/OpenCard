import { computed, effect, gpuView, Image, lifecycle, ShaderEffect, signal } from 'nsh';
import type { ViewProps } from 'nsh';
import logoPhaseMap from '../../../assets/opencard-logo-phase-map.png';
import staticLogo from '../../../assets/opencard-logo.png';
import staticWordmark from '../../../assets/public/opencard-wordmark.png';
import wordmarkBrightnessMap from '../../../assets/opencard-wordmark-brightness-map.png';
import wordmarkPhaseMap from '../../../assets/opencard-wordmark-phase-map.png';
import { useOcTheme } from '../../theme/ThemeProvider';
import { buildPhasePalette, packPhasePalette, PHASE_LOGO_ASPECT, PHASE_WORDMARK_ASPECT } from './phaseImage';
import type { OcPhaseImageDirection, OcPhaseImageFit } from './phaseImage';
export type { OcPhaseImageDirection, OcPhaseImageFit };
interface PhaseHostProps {
  logo: boolean;
  palette: number[];
  paused: boolean;
  phaseSpan: number;
  direction: string;
  fit: string;
  durationMs: number;
  src: string;
  brightnessSrc: string;
}
interface PhaseHostEvents {
  ready: { logo: boolean };
  error: { message: string };
}
const PhaseView = gpuView<PhaseHostProps, PhaseHostEvents>('oc.phase', {
  props: ['logo', 'palette', 'paused', 'phaseSpan', 'direction', 'fit', 'durationMs', 'src', 'brightnessSrc'],
  events: ['ready', 'error'],
});
export interface OcPhaseImageProps {
  /** Set only on hosts registering the Gate 4 texture renderer. */
  nativeRenderer?: boolean;
  visible?: boolean;
  src?: string;
  brightnessSrc?: string;
  from?: string;
  to?: string;
  durationMs?: number;
  phaseSpan?: number;
  direction?: OcPhaseImageDirection;
  fit?: OcPhaseImageFit;
  playing?: boolean;
  alt?: string;
  logo?: boolean;
  onReady?: (event: { logo: boolean }) => void;
  onError?: (event: { message: string }) => void;
  testID?: string;
  style?: ViewProps['style'];
}

// Portable shader host: two adjacent child images form an atlas. The effect
// samples their straight colors, so it must return straight (not premultiplied) RGB.
export const phaseShader = `
struct Uniforms {
  lut: array<vec4f, 192>, ratio: f32, fit: f32, speed: f32, span: f32, light: f32,
}
fn channel(i: u32) -> f32 { return uniforms.lut[i / 4u][i % 4u]; }
fn palette(i: u32) -> vec3f {
  let j = 3u * i;
  return vec3f(channel(j), channel(j + 1u), channel(j + 2u));
}
fn shade(at: vec2f) -> vec4f {
  let ratio = uniforms.ratio * nsh.size.y / max(1.0, nsh.size.x);
  let fit = vec2f(1.0 / ratio, ratio);
  var scale = vec2f(1.0);
  if (uniforms.fit > 0.0) { scale = max(fit, scale); }
  if (uniforms.fit < 0.0) { scale = min(fit, scale); }
  let uv = (at - 0.5) * scale + 0.5;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return vec4f(0.0); }
  let width = 1.0 / (1.0 + uniforms.light);
  let pad = 0.5 / max(nsh.size.x * nsh.scale, 2.0);
  let p = vec2f(clamp(uv.x * width, pad, width - pad), uv.y);
  let phase = sample_content(p);
  let light = sample_content(p + vec2f(1.0 - width, 0.0));
  let luma = vec3f(0.2126, 0.7152, 0.0722);
  let t = fract(dot(phase.rgb, luma) * uniforms.span - nsh.time * uniforms.speed) * 255.0;
  let i = u32(t);
  let color = mix(palette(i), palette(min(255u, i + 1u)), fract(t));
  let brightness = mix(1.0, mix(0.72, 1.18, dot(light.rgb, luma)), uniforms.light);
  let alpha = smoothstep(0.02, 0.98, mix(phase.a, light.a, uniforms.light));
  return vec4f(saturate(color * brightness), alpha);
}
`;

export function OcPhaseImage(props: OcPhaseImageProps) {
  const theme = useOcTheme();
  const isLogo = () => props.logo ?? props.src === undefined;
  const palette = computed(() => buildPhasePalette(
    props.from || theme.staticColor('accent'),
    props.to || theme.staticColor('accent-neighbor'),
  ));
  effect(() => {
    if (palette() === null) {
      props.onError?.({ message: 'OcPhaseImage colors must use #RGB or #RRGGBB format.' });
    }
  });
  const paused = () => props.playing === false || props.visible === false || theme.reduced() || lifecycle() === 'background';
  const aspect = () => isLogo() ? PHASE_LOGO_ASPECT : PHASE_WORDMARK_ASPECT;
  const src = () => props.src ?? (isLogo() ? logoPhaseMap.url : wordmarkPhaseMap.url);
  const light = () => props.brightnessSrc ?? (isLogo() || props.src ? '' : wordmarkBrightnessMap.url);
  const duration = () => Math.max(1, (props.durationMs ?? 10000) * 100 / theme.phaseImageSpeed());
  const ratio = signal(aspect());
  const loaded = signal('');
  const brightness = signal('');
  const packed = computed(() => packPhasePalette(palette() ?? new Array<number>(768).fill(0)));
  const ready = () => loaded() === src() && (!light() || brightness() === light());
  effect(() => {
    if (!props.nativeRenderer && ready() && palette()) props.onReady?.({ logo: isLogo() });
  });
  if (!props.nativeRenderer) {
    return <>{!theme.shaders() ? <Image testID={props.testID} accessibilityLabel={props.alt}
      src={props.src ?? (isLogo() ? staticLogo.url : staticWordmark.url)}
      onLoad={() => props.onReady?.({ logo: isLogo() })} onError={props.onError}
      style={[{ width: '100%', aspectRatio: aspect(), objectFit: props.fit ?? 'contain' }, props.style]} />
      : <ShaderEffect source={phaseShader} paused={paused()} testID={props.testID} accessibilityLabel={props.alt}
      uniforms={{
        lut: packed(), ratio: ratio(), fit: props.fit === 'fill' ? 0 : props.fit === 'cover' ? -1 : 1,
        speed: (props.direction === 'reverse' ? -1000 : 1000) / duration(),
        span: Math.max(0.0001, props.phaseSpan ?? 1), light: light() ? 1 : 0,
      }}
      style={[{ width: '100%', aspectRatio: ratio(), flexDirection: 'row', opacity: ready() && palette() ? 1 : 0 }, props.style]}>
      <Image src={src()} fadeDuration={0} onError={props.onError}
        onLoad={({ size }) => { if (size.height) ratio.set(size.width / size.height); loaded.set(src()); }}
        style={{ flex: 1, height: '100%', objectFit: 'fill' }} />
      {!!light() && <Image src={light()} onLoad={() => brightness.set(light())} onError={props.onError}
        fadeDuration={0} style={{ flex: 1, height: '100%', objectFit: 'fill' }} />}
    </ShaderEffect>}</>;
  }
  return <PhaseView testID={props.testID}
    accessibilityLabel={props.alt || undefined}
    style={[{
      width: '100%', aspectRatio: `${aspect()}/1`, overflow: 'hidden', opacity: palette() ? 1 : 0,
    }, props.style]}
    logo={isLogo()} palette={palette() ?? []} paused={paused()}
    phaseSpan={Math.max(0.0001, props.phaseSpan ?? 1)}
    direction={props.direction ?? 'forward'} fit={props.fit ?? 'contain'}
    durationMs={duration()}
    src={src()} brightnessSrc={light()}
    onReady={props.onReady} onError={props.onError} />;
}
