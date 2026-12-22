import { CONTINUOUS_COLOR_TOKENS, HALFWAY_SNAP_COLOR_TOKENS } from '../foundation/theme';
import type { OcThemeTokenKey, OcThemeTokens } from '../foundation/themeTokens';

export const PRE_HALF = Math.fround(0.5 - 2 ** -25);
export const animatedKeys = [...CONTINUOUS_COLOR_TOKENS, ...HALFWAY_SNAP_COLOR_TOKENS];
export type ColorKey = typeof animatedKeys[number];
type Rgba = [number, number, number, number];

function oklch(l: number, c: number, h: number): Rgba {
  const a = c * Math.cos(h * Math.PI / 180);
  const b = c * Math.sin(h * Math.PI / 180);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const encode = (v: number) => 255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1/2.4) - 0.055));
  return [
    encode(4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z),
    encode(-1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z),
    encode(-0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z),
    255,
  ];
}

export function cssRgba(color: string): Rgba {
  if (color === 'transparent') return [0, 0, 0, 0];
  if (color[0] === '#') {
    const value = color.slice(1);
    const full = value.length < 5 ? Array.from(value, ch => ch + ch).join('') : value;
    return [0, 2, 4, 6].map(i => parseInt(full.slice(i, i + 2) || 'ff', 16)) as Rgba;
  }
  const values = color.match(/-?[\d.]+%?/g) ?? [];
  const number = (i: number) => parseFloat(values[i]);
  const fraction = (i: number) => number(i) / (values[i]?.endsWith('%') ? 100 : 1);
  if (color.startsWith('oklch(')) {
    const rgba = oklch(fraction(0), number(1), number(2));
    rgba[3] = values[3] ? fraction(3) * 255 : 255;
    return rgba;
  }
  if (color.startsWith('rgb')) return [number(0), number(1), number(2), values[3] ? fraction(3) * 255 : 255];
  throw new Error('Unsupported OpenCard color: ' + color);
}

function hex(rgba: Rgba): string {
  return '#' + rgba.map(n => Math.round(n).toString(16).padStart(2, '0')).join('');
}

export function colorWithAlpha(color: string, opacity: number): string {
  const rgba = cssRgba(color);
  rgba[3] *= Math.min(1, Math.max(0, opacity));
  return hex(rgba);
}

export function resolveColor(tokens: OcThemeTokens, key: OcThemeTokenKey): string {
  const value = tokens[key];
  if (value === 'currentColor') return resolveColor(tokens, '--oc-fg-default');
  const reference = /^var\((--oc-[\w-]+)\)$/.exec(value);
  if (reference) return resolveColor(tokens, reference[1] as OcThemeTokenKey);
  const mix = /^color-mix\(in srgb, var\((--oc-[\w-]+)\) (\d+)%, transparent\)$/.exec(value);
  if (mix) return colorWithAlpha(resolveColor(tokens, mix[1] as OcThemeTokenKey), Number(mix[2]) / 100);
  return hex(cssRgba(value));
}

export function bezier(t: number): number {
  if (t <= 0 || t >= 1) return t;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const u = (lo + hi) / 2;
    if (0.6 * u * (1 - u) ** 2 + u ** 3 < t) lo = u;
    else hi = u;
  }
  const u = (lo + hi) / 2;
  return u * u * (3 - 2 * u);
}

const times = Array.from({ length: 49 }, (_, i) => Math.fround(i / 48));
const easing = times.map(bezier);
const snaps = new Set<string>(HALFWAY_SNAP_COLOR_TOKENS);
export type ColorTrack = { inputRange: number[]; outputRange: string[] };

export function colorTrack(from: string, to: string, snap: boolean): ColorTrack {
  if (snap) return { inputRange: [0, PRE_HALF, 0.5, 1], outputRange: [from, from, to, to] };
  const a = cssRgba(from);
  const b = cssRgba(to);
  return {
    inputRange: times,
    outputRange: easing.map((t, i) => {
      if (i === 0) return from;
      if (i === 48) return to;
      const left = (1 - t) * a[3];
      const right = t * b[3];
      const alpha = left + right;
      const channel = (k: number) => alpha ? (left * a[k] + right * b[k]) / alpha : 0;
      return hex([channel(0), channel(1), channel(2), alpha]);
    }),
  };
}

export function sampleTrack(track: ColorTrack, t: number): string {
  const n = track.inputRange.findIndex(stop => stop >= t);
  if (n <= 0) return track.outputRange[n === 0 ? 0 : track.outputRange.length - 1];
  const a = cssRgba(track.outputRange[n - 1]);
  const b = cssRgba(track.outputRange[n]);
  const s = (t - track.inputRange[n - 1]) / (track.inputRange[n] - track.inputRange[n - 1]);
  return hex(a.map((v, i) => v + (b[i] - v) * s) as Rgba);
}

export function themeTracks(to: OcThemeTokens, start: (key: ColorKey) => string): Record<ColorKey, ColorTrack> {
  return Object.fromEntries(animatedKeys.map(key => [
    key, colorTrack(start(key), resolveColor(to, key), snaps.has(key)),
  ])) as Record<ColorKey, ColorTrack>;
}
