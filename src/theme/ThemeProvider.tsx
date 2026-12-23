import { batch, cleanup, context, createAnimatedValue, effect, Easing, pixelRatio, reduceMotion, shadersAvailable, signal,
  untracked } from 'nsh';
import type { AnimatedNode, JSX } from 'nsh';
import { resolveGlassIntensity, resolveMotionDuration, resolveOcThemeTokens, THEME_DURATIONS_MS } from '../foundation/theme';
import type { OcThemeTypography, OcTransitionSpeed } from '../foundation/theme';
import type { OcThemeColorOverrides, OcThemeId, OcThemeTokenKey } from '../foundation/themeTokens';
import { DEFAULT_OC_THEME } from '../foundation/themes';
import { animatedKeys, colorWithAlpha, resolveColor, sampleTrack, themeTracks } from './colors';
import type { ColorKey, ColorTrack } from './colors';

export type OcColor = string | AnimatedNode;
export type OcToken = OcThemeTokenKey extends `--oc-${infer Name}` ? Name : never;
type TokenName = OcThemeTokenKey | OcToken;
const asKey = (name: TokenName) => (name.startsWith('--oc-') ? name : '--oc-' + name) as OcThemeTokenKey;
const defaultTokens = resolveOcThemeTokens(DEFAULT_OC_THEME);
const isAnimated = new Set<string>(animatedKeys);
export const hairline = () => 1 / (pixelRatio() || 1);

export interface OcTheme {
  id(): OcThemeId;
  tokens(): ReturnType<typeof resolveOcThemeTokens>;
  token(name: TokenName): string;
  number(name: TokenName): number;
  color(name: TokenName, alpha?: number): OcColor;
  staticColor(name: TokenName, alpha?: number): string;
  speed(): OcTransitionSpeed;
  reduced(): boolean;
  duration(ms: number): number;
  backdrop(): boolean;
  veil(): OcColor;
  glass(): ReturnType<typeof resolveGlassIntensity>;
  phaseImageSpeed(): number;
  shaders(): boolean;
}

function makeTheme(
  props: ThemeProviderProps,
  color: OcTheme['color'],
  tokens: OcTheme['tokens'],
): OcTheme {
  const token = (name: TokenName) => tokens()[asKey(name)];
  const number = (name: TokenName) => {
    if (asKey(name) === '--oc-border-width') return hairline();
    const value = token(name);
    const reference = /^var\((--oc-[\w-]+)\)$/.exec(value);
    return parseFloat(reference ? token(reference[1] as OcThemeTokenKey) : value);
  };
  const staticColor = (name: TokenName, alpha = 1) => colorWithAlpha(resolveColor(tokens(), asKey(name)), alpha);
  const speed = () => props.speed ?? '1x';
  const reduced = () => !!props.reduceMotion || reduceMotion() || speed() === 'off';
  const backdrop = () => props.backdrop === true;
  return {
    id: () => props.theme ?? DEFAULT_OC_THEME, tokens, token,
    number,
    color, staticColor, speed, reduced,
    duration: ms => reduced() ? 0 : resolveMotionDuration(ms, speed()),
    backdrop, veil: () => color('bg-base', backdrop() ? 0.75 : 1),
    glass: () => resolveGlassIntensity(props.glassIntensity ?? 50),
    phaseImageSpeed: () => Math.min(400, Math.max(25, props.phaseImageSpeed ?? 100)),
    shaders: () => !props.softwareRenderer && shadersAvailable(),
  };
}

export interface ThemeProviderProps {
  theme?: OcThemeId;
  overrides?: OcThemeColorOverrides;
  accentNeighborAngle?: number;
  typography?: OcThemeTypography;
  speed?: OcTransitionSpeed;
  reduceMotion?: boolean;
  /** True only after the host has enabled system material. */
  backdrop?: boolean;
  glassIntensity?: number;
  phaseImageSpeed?: number;
  /** GTK Cairo may be active even when wgpu exposes a separate device. */
  softwareRenderer?: boolean;
  children?: JSX.Element;
}

const defaults = makeTheme({}, (name, alpha = 1) => colorWithAlpha(resolveColor(defaultTokens, asKey(name)), alpha),
  () => defaultTokens);
export const useOcTheme = context<OcTheme>(defaults);

export function ThemeProvider(props: ThemeProviderProps) {
  const resolve = () => resolveOcThemeTokens(props.theme ?? DEFAULT_OC_THEME,
    props.overrides, props.accentNeighborAngle, props.typography);
  const clock = createAnimatedValue(1);
  const tokens = signal(resolve());
  const tracks = signal<Record<ColorKey, ColorTrack> | undefined>(undefined);
  const nodes = new Map<string, AnimatedNode>();
  let generation = 0;
  let active = 0;
  let activeDuration = 0;
  const theme = makeTheme(props, (name, alpha = 1) => {
    const key = asKey(name);
    const group = tracks();
    if (!group || !isAnimated.has(key)) return theme.staticColor(name, alpha);
    const id = key + ':' + alpha;
    let node = nodes.get(id);
    if (!node) {
      const track = group[key as ColorKey];
      node = clock.interpolate(alpha === 1 ? track : {
        inputRange: track.inputRange, outputRange: track.outputRange.map(v => colorWithAlpha(v, alpha)),
      });
      nodes.set(id, node);
    }
    return node;
  }, tokens);

  let previous = untracked(tokens);
  effect(() => {
    const next = resolve();
    const duration = theme.duration(THEME_DURATIONS_MS.theme);
    const from = previous;
    const changed = animatedKeys.some(key => resolveColor(from, key) !== resolveColor(next, key));
    previous = next;
    if (!changed && (!active || duration === activeDuration) && (duration || !untracked(tracks))) {
      if (Object.keys(next).some(key => next[key as OcThemeTokenKey] !== from[key as OcThemeTokenKey])) {
        const update = generation;
        queueMicrotask(() => { if (generation === update) tokens.set(next); });
      }
      return;
    }
    const request = ++generation;
    if (!duration) {
      active = 0;
      activeDuration = 0;
      clock.set(1);
      nodes.clear();
      queueMicrotask(() => {
        if (generation === request) batch(() => { tracks.set(undefined); tokens.set(next); });
      });
      return;
    }
    const update = async () => {
      const oldTracks = untracked(tracks);
      const t = active ? Math.fround((await clock.stop()).value) : 1;
      if (request !== generation) return;
      const group = themeTracks(next, key => oldTracks ? sampleTrack(oldTracks[key], t) : resolveColor(from, key));
      active = request;
      activeDuration = duration;
      clock.set(0);
      nodes.clear();
      batch(() => { tracks.set(group); tokens.set(next); });
      // colorTrack bakes --oc-ease into the continuous samples. Keep this timebase
      // linear so the discrete tracks still switch at exactly 600/1200 ms.
      await clock.timing(1, { duration: changed ? duration : duration * (1 - t), easing: Easing.linear });
      if (active === request && generation === request) {
        active = 0;
        activeDuration = 0;
        tracks.set(undefined);
        nodes.clear();
      }
    };
    queueMicrotask(() => { if (generation === request) void update(); });
  });
  cleanup(() => {
    ++generation;
    active = 0;
    activeDuration = 0;
    clock.set(1);
  });
  return <useOcTheme.Provider value={theme}>{props.children}</useOcTheme.Provider>;
}

export const OcThemeProvider = ThemeProvider;
export const OcThemeClock = ThemeProvider;
