/** Built-in theme presets, copied from the original app settings contract. */
import { OC_THEME_REGISTRY } from '../../foundation/themes';
import type { OcThemeColorOverrides, OcThemeId } from '../../foundation/themeTokens';
import type { ThemeDefinition, ThemeSettings } from './model';

export interface ThemePresetDefinition {
  id: string;
  /** Locale key under settings.values, when one exists. */
  labelKey: string;
  fallbackLabel: string;
  colors: Required<OcThemeColorOverrides>;
  accentNeighborAngle: number;
}

function registryColors(themeId: OcThemeId, accent?: string): Required<OcThemeColorOverrides> {
  const reg = OC_THEME_REGISTRY[themeId];
  return {
    '--oc-accent': (accent ?? reg['--oc-accent']).toUpperCase(),
    '--oc-bg-base': reg['--oc-bg-base'].toUpperCase(),
    '--oc-fg-default': reg['--oc-fg-default'].toUpperCase(),
  };
}

function def(
  id: string, labelKey: string, fallbackLabel: string,
  colors: Required<OcThemeColorOverrides>, accentNeighborAngle: number,
): ThemePresetDefinition {
  return { id, labelKey, fallbackLabel, colors, accentNeighborAngle };
}

export const BUILTIN_THEME_PRESETS: Record<OcThemeId, readonly ThemePresetDefinition[]> = {
  dark: [
    def('default', 'settings.values.openCardDarkTheme', 'OpenCard Dark', registryColors('dark'), -50),
    def('graphite', 'settings.values.graphiteTheme', 'Graphite', registryColors('dark', '#FFFFFF'), -50),
    def('grass-block', 'settings.values.grassBlockTheme', 'Grass Block',
      { '--oc-accent': '#75FF53', '--oc-bg-base': '#34251A', '--oc-fg-default': '#CCCCCC' }, -50),
    def('deep-sea', 'settings.values.deepSeaTheme', 'Deep Sea',
      { '--oc-accent': '#4CC9F0', '--oc-bg-base': '#071A2B', '--oc-fg-default': '#D9EDF7' }, -40),
    def('ember', 'settings.values.emberTheme', 'Ember',
      { '--oc-accent': '#FF7A45', '--oc-bg-base': '#241713', '--oc-fg-default': '#E8D8D0' }, 35),
    def('ink-bamboo', 'settings.values.inkBambooTheme', 'Ink Bamboo',
      { '--oc-accent': '#78C091', '--oc-bg-base': '#101A16', '--oc-fg-default': '#D5E2DA' }, -110),
  ],
  light: [
    def('default', 'settings.values.openCardLightTheme', 'OpenCard Light', registryColors('light'), -50),
    def('graphite', 'settings.values.graphiteTheme', 'Graphite', registryColors('light', '#000000'), -50),
    def('morning-mist', 'settings.values.morningMistTheme', 'Morning Mist',
      { '--oc-accent': '#5879FA', '--oc-bg-base': '#F2F5FB', '--oc-fg-default': '#283044' }, -35),
    def('sakura-paper', 'settings.values.sakuraPaperTheme', 'Sakura Paper',
      { '--oc-accent': '#DE4285', '--oc-bg-base': '#FFF6FA', '--oc-fg-default': '#3D2933' }, 40),
    def('dune', 'settings.values.duneTheme', 'Dune',
      { '--oc-accent': '#B27328', '--oc-bg-base': '#FFF8E9', '--oc-fg-default': '#3B3022' }, -45),
    def('mint', 'settings.values.mintTheme', 'Mint',
      { '--oc-accent': '#1B916F', '--oc-bg-base': '#F1FBF7', '--oc-fg-default': '#203A33' }, 45),
  ],
};

export function getThemePreset(themeId: OcThemeId, presetId: string): ThemePresetDefinition | null {
  return BUILTIN_THEME_PRESETS[themeId].find(p => p.id === presetId) ?? null;
}

export function matchingPreset(id: OcThemeId, current: ThemeDefinition, presets: ThemeSettings['presets']) {
  const builtin = current.fontFamily === 'system' ? resolvePresetId(id, current.colors, current.accentNeighborAngle) : '';
  if (builtin) return builtin;
  const keys = Object.keys(current.colors) as (keyof OcThemeColorOverrides)[];
  const saved = presets.find(({ definition: d }) => current.fontFamily === d.fontFamily
    && current.accentNeighborAngle === d.accentNeighborAngle && keys.every(k => current.colors[k] === d.colors[k]));
  return saved ? 'user:' + saved.name : '';
}

export function importedPreset(id: OcThemeId, current: ThemeDefinition, presets: ThemeSettings['presets'], name: string): ThemeSettings {
  const existing = matchingPreset(id, current, presets);
  if (existing) return { ...current, presetId: existing, presets };
  const taken = new Set(presets.map(p => p.name.toLowerCase()));
  let unique = name;
  for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = name + ' ' + n;
  return { ...current, presetId: 'user:' + unique, presets: [...presets, { name: unique, definition: current }] };
}

/**
 * Resolve which preset the current seeds match (the original app does the same
 * three-way compare); an empty result means a custom theme.
 */
export function resolvePresetId(
  themeId: OcThemeId, colors: OcThemeColorOverrides, accentNeighborAngle: number,
): string {
  for (const preset of BUILTIN_THEME_PRESETS[themeId]) {
    const sameColors = (['--oc-accent', '--oc-bg-base', '--oc-fg-default'] as const)
      .every(token => (preset.colors[token] ?? '').toUpperCase() === (colors[token] ?? '').toUpperCase());
    if (sameColors && preset.accentNeighborAngle === accentNeighborAngle) return preset.id;
  }
  return '';
}
