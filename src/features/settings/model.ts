/**
 * Settings state contract for the NSH shell.
 *
 * The UI works on a flat projection (theme / overrides / speed / ...) so the
 * ThemeProvider can consume it directly, while normalizeSettings also accepts
 * the original nested AppSettings shape so persisted files keep working.
 */
import { clampBaseFontSize, DEFAULT_BASE_FONT_SIZE } from '../../foundation/baseFontSize';
import { OC_EDITABLE_THEME_COLOR_KEYS } from '../../foundation/themeTokens';
import type { OcThemeColorOverrides, OcThemeId } from '../../foundation/themeTokens';
import type { OcTransitionSpeed } from '../../foundation/theme';
import { normalizeAllowedHost } from '../network-resources/networkPolicy';
import { BUILTIN_THEME_PRESETS, getThemePreset, matchingPreset } from './presets';

export type SettingsThemePreference = OcThemeId | 'system';
export type SettingsLanguage = 'system' | 'zh-CN' | 'en-US' | `${string}.json`;
export type SettingsCategoryKey =
  | 'general' | 'appearance' | 'workspace' | 'versionControl'
  | 'storage' | 'network' | 'updates' | 'about';
export type NetworkMode = 'deny' | 'allow-all' | 'allowlist';
export type StructureTreeSelectionBehavior = 'none' | 'expand' | 'expand-exclusive';

export interface ThemeDefinition {
  colors: Required<OcThemeColorOverrides>;
  accentNeighborAngle: number;
  fontFamily: string;
}
export interface ThemeSettings extends ThemeDefinition {
  presetId: string;
  presets: { name: string; definition: ThemeDefinition }[];
}
export interface SettingsState {
  themes: Record<OcThemeId, ThemeSettings>;
  theme: SettingsThemePreference;
  overrides: OcThemeColorOverrides;
  accentNeighborAngle: number;
  speed: OcTransitionSpeed;
  glassIntensity: number;
  /** Window material: Mica Alt on Windows, Vibrancy on macOS (host applies it). */
  backdrop: boolean;
  baseFontSize: number;
  language: SettingsLanguage;
  presetId: string;
  fontFamily: string;
  phaseImageSpeed: number;
  launchOnStartup: boolean;
  reopenLastProject: boolean;
  watchFiles: boolean;
  watchedFolders: string[];
  titleBarNoticeHistoryLimit: number;
  tipsEnabled: boolean;
  tipsIntervalMinutes: number;
  dragHints: boolean;
  showReleaseNotesAfterUpdate: boolean;
  seenReleaseNotesVersion: string;
  openCdeWorkbookAfterExport: boolean;
  cachePackageLimitGb: number;
  cacheNetworkLimitGb: number;
  customBlockMaxDepth: number;
  customBlockMaxNodes: number;
  autoSave: boolean;
  autoSaveIntervalSeconds: number;
  structureTreeSelectionBehavior: StructureTreeSelectionBehavior;
  structureTreeScrollToSelection: boolean;
  dataTableFieldMenuMode: 'category' | 'expanded';
  hideDotFiles: boolean;
  showWelcomeBackground: boolean;
  showSelectionPositionOnMove: boolean;
  showSelectionSizeOnResize: boolean;
  alignmentSnappingEnabledByDefault: boolean;
  historyEntryLimit: number;
  cdeDotGridSpacingMm: number;
  publisherKey: string;
  committerName: string;
  committerEmail: string;
  createInitialCommit: boolean;
  networkMode: NetworkMode;
  allowedHosts: string[];
}

export interface SettingsCacheUsage {
  directories?: readonly { path: string; bytes: number }[];
  packages: number;
  network: number;
  staged: number;
}

export interface SettingsLocaleOption {
  id: string;
  label: string;
  missing?: boolean;
}

/** Host capabilities the dialog needs but must not own (no DOM, no fs here). */
export interface SettingsPorts {
  materialAvailable?: boolean;
  seenTutorials?: readonly { id: string; title: string }[];
  forgetTutorial?(id: string): void;
  cacheUsage?: SettingsCacheUsage;
  projectOpen?: boolean;
  releaseNotes?: string;
  updateAvailableVersion?: string;
  checkingUpdates?: boolean;
  downloadingUpdate?: boolean;
  updateDownloaded?: boolean;
  installingUpdate?: boolean;
  updateMessage?: string;
  fonts?: readonly string[];
  locales?: readonly SettingsLocaleOption[];
  onClearCache?: () => void;
  onCheckUpdates?: () => void;
  onDownloadUpdate?: () => void;
  onRefreshLocales?: () => void;
  onOpenLocaleFolder?: () => void;
  onRegeneratePublisherKey?: () => string | void;
  onCopyTheme?: (text: string) => void;
  onReadTheme?: () => string | null | Promise<string | null>;
  onAdaptProject?: () => void;
  /** At the bridge boundary, invalidate the directory cache and reread the root. The shell persists the empty expansion. */
  onResetProjectWorkspace?: () => void;
  onOpenExternal?: (target: string) => void;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const boolOr = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const strOr = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback);
const clampNum = (v: unknown, lo: number, hi: number, fallback: number): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(hi, Math.max(lo, Math.round(v)));
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly string[]).includes(v as string) ? (v as T) : fallback;

/** Original clamp rules, kept so old settings files normalize identically. */
export const clampGlassIntensity = (v: unknown): number => clampNum(v, 0, 100, 60);
export const clampAccentNeighborAngle = (v: unknown): number => clampNum(v, -180, 180, -50);
export const clampPhaseImageSpeed = (v: unknown): number => clampNum(v, 25, 400, 100);
export const clampCacheLimitGb = (v: unknown, fallback: number): number =>
  clampNum(v, 1, 32, fallback);
export const clampHistoryEntryLimit = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 100;
  return Math.min(1000, Math.max(10, Math.round(v / 10) * 10));
};

const HEX6 = /^#[0-9a-f]{6}$/i;
export function normalizeOverrides(value: unknown): OcThemeColorOverrides {
  if (!isRecord(value)) return {};
  const result: OcThemeColorOverrides = {};
  for (const token of OC_EDITABLE_THEME_COLOR_KEYS) {
    const color = value[token];
    if (typeof color === 'string' && HEX6.test(color)) result[token] = color.toUpperCase();
  }
  return result;
}

/** Trim, lowercase, drop a trailing dot; an optional wildcard prefix is kept. */
export function normalizeHost(input: unknown): string | null {
  return typeof input === 'string' ? normalizeAllowedHost(input) : null;
}

export function normalizeHosts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    const host = normalizeHost(item);
    if (host && !seen.has(host)) { seen.add(host); result.push(host); }
  }
  return result;
}

/** Publisher ids are opaque slugs; regenerate without any DOM crypto API. */
export function createPublisherKey(): string {
  return 'publisher-' + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0');
}

// As in AppSettings, invalid input falls back to the session default. Only
// explicit regeneration should mint another identity, not reading a file.
const DEFAULT_PUBLISHER_KEY = createPublisherKey();
const SLUG_OK = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/;
export function normalizePublisherKey(value: unknown): string {
  const slug = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return SLUG_OK.test(slug) && !slug.includes('--') ? slug : DEFAULT_PUBLISHER_KEY;
}

function committerField(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 128);
}

export function defaultCommitterEmail(name: string): string {
  const slug = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9._-]/gu, c => /[\p{L}\p{N}]/u.test(c) ? '-u' + c.codePointAt(0)!.toString(16) + '-' : '-')
    .replace(/-+/g, '-').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  return (slug || 'item') + '@noreply.example';
}

export function resolveCommitterIdentity(state: SettingsState): { name: string; email: string } {
  const name = state.committerName.trim() || state.publisherKey;
  return { name, email: state.committerEmail.trim() || defaultCommitterEmail(name) };
}

/** Theme exchange format (opencard-theme v1), identical to the original app. */
export function serializeTheme(state: SettingsState): string {
  const body = JSON.stringify({
    format: 'opencard-theme',
    version: 1,
    colors: {
      accent: state.overrides['--oc-accent'] ?? '#9045F9',
      background: state.overrides['--oc-bg-base'] ?? '#1E1E1E',
      foreground: state.overrides['--oc-fg-default'] ?? '#CCCCCC',
    },
    accentNeighborAngle: state.accentNeighborAngle,
    fontFamily: state.fontFamily || 'system',
  }, null, 2);
  return body + '\n';
}

export function parseTheme(content: string): Partial<SettingsState> | null {
  let value: unknown;
  try { value = JSON.parse(content); } catch { return null; }
  if (!isRecord(value) || value.format !== 'opencard-theme' || value.version !== 1) return null;
  if (!isRecord(value.colors)) return null;
  const accent = value.colors.accent;
  const background = value.colors.background;
  const foreground = value.colors.foreground;
  const colorsOk = [accent, background, foreground].every(
    c => typeof c === 'string' && HEX6.test(c));
  if (!colorsOk) return null;
  const angle = value.accentNeighborAngle;
  if (typeof angle !== 'number' || !Number.isFinite(angle) || angle < -180 || angle > 180) return null;
  return {
    overrides: {
      '--oc-accent': (accent as string).toUpperCase(),
      '--oc-bg-base': (background as string).toUpperCase(),
      '--oc-fg-default': (foreground as string).toUpperCase(),
    },
    accentNeighborAngle: Math.round(angle),
    fontFamily: typeof value.fontFamily === 'string' ? value.fontFamily : 'system',
    presetId: '',
  };
}

function definition(id: OcThemeId, input: Record<string, unknown>): ThemeDefinition {
  return {
    colors: { ...BUILTIN_THEME_PRESETS[id][0]!.colors, ...normalizeOverrides(input.colors) },
    fontFamily: strOr(input.fontFamily, '').trim() || 'system',
    accentNeighborAngle: clampAccentNeighborAngle(input.accentNeighborAngle),
  };
}

function readTheme(id: OcThemeId, raw?: unknown): ThemeSettings {
  const input = isRecord(raw) ? raw : {};
  const current = definition(id, input);
  const presets: ThemeSettings['presets'] = [];
  const list = input.presets ?? input.userPresets;
  if (Array.isArray(list)) for (const item of list) {
    if (!isRecord(item) || !isRecord(item.definition)) continue;
    const name = strOr(item.name, '').trim();
    if (!name || presets.some(p => p.name === name)) continue;
    presets.push({ name, definition: definition(id, item.definition) });
  }
  const selected = typeof input.presetId === 'string' ? input.presetId.trim() : matchingPreset(id, current, presets);
  const presetId = getThemePreset(id, selected) || presets.some(p => 'user:' + p.name === selected) ? selected : '';
  return { ...current, presets, presetId };
}

export function savePreset(theme: ThemeSettings, label: string): ThemeSettings {
  const name = label.trim();
  const old = theme.presetId.startsWith('user:') ? theme.presetId.slice(5) : '';
  if (!name || name === old) return theme;
  const { colors, fontFamily, accentNeighborAngle } = theme;
  const presets = theme.presets.filter(item => item.name !== old && item.name !== name);
  presets.push({ name, definition: { colors: { ...colors }, fontFamily, accentNeighborAngle } });
  return { ...theme, presetId: 'user:' + name, presets };
}

export function deletePreset(theme: ThemeSettings): ThemeSettings {
  if (!theme.presetId.startsWith('user:')) return theme;
  return { ...theme, presetId: '', presets: theme.presets.filter(p => 'user:' + p.name !== theme.presetId) };
}

export function defaultSettings(): SettingsState {
  return {
    themes: { dark: readTheme('dark'), light: readTheme('light') },
    theme: 'system',
    overrides: {},
    accentNeighborAngle: -50,
    speed: '1x',
    glassIntensity: 60,
    backdrop: false,
    baseFontSize: DEFAULT_BASE_FONT_SIZE,
    language: 'system',
    presetId: 'default',
    fontFamily: 'system',
    phaseImageSpeed: 100,
    launchOnStartup: false,
    reopenLastProject: false,
    watchFiles: true,
    watchedFolders: [],
    titleBarNoticeHistoryLimit: 128,
    tipsEnabled: true,
    tipsIntervalMinutes: 5,
    dragHints: true,
    showReleaseNotesAfterUpdate: true,
    seenReleaseNotesVersion: '',
    openCdeWorkbookAfterExport: true,
    cachePackageLimitGb: 2,
    cacheNetworkLimitGb: 1,
    customBlockMaxDepth: 32,
    customBlockMaxNodes: 10000,
    autoSave: true,
    autoSaveIntervalSeconds: 30,
    structureTreeSelectionBehavior: 'expand-exclusive',
    structureTreeScrollToSelection: true,
    dataTableFieldMenuMode: 'category',
    hideDotFiles: true,
    showWelcomeBackground: true,
    showSelectionPositionOnMove: true,
    showSelectionSizeOnResize: true,
    alignmentSnappingEnabledByDefault: true,
    historyEntryLimit: 100,
    cdeDotGridSpacingMm: 5,
    publisherKey: DEFAULT_PUBLISHER_KEY,
    committerName: '',
    committerEmail: '',
    createInitialCommit: true,
    networkMode: 'deny',
    allowedHosts: [],
  };
}

/**
 * Accepts either the flat SettingsState or the original nested AppSettings.
 * Unknown or invalid fields fall back to defaults, exactly like the original
 * normalizeAppSettings boundary.
 */
export function normalizeSettings(raw: unknown): SettingsState {
  const d = defaultSettings();
  if (!isRecord(raw)) return d;
  const pick = (...keys: string[]): unknown => {
    for (const key of keys) {
      let cur: unknown = raw;
      for (const part of key.split('.')) {
        if (!isRecord(cur)) { cur = undefined; break; }
        cur = cur[part];
      }
      if (cur !== undefined) return cur;
    }
    return undefined;
  };
  const lang = strOr(pick('language', 'appearance.locale'), '');
  const language = lang === 'zh-CN' || lang === 'en-US' || /^[^\\/:*?"<>|\x00-\x1f]+\.json$/.test(lang)
    ? lang as SettingsLanguage : d.language;
  const themeRaw = pick('theme', 'appearance.theme');
  const active = themeRaw === 'light' ? 'light' : 'dark';
  const themes = {
    dark: readTheme('dark', pick('themes.dark', 'appearance.themes.dark')),
    light: readTheme('light', pick('themes.light', 'appearance.themes.light')),
  };
  if (!pick('themes.' + active, 'appearance.themes.' + active)) {
    themes[active] = readTheme(active, { ...raw, colors: raw.overrides });
  }
  const folders = pick('watchedFolders');
  const dotGridRaw = pick('cdeDotGridSpacingMm', 'workspace.cdeDotGridSpacingMm');
  return {
    theme: themeRaw === 'system' || themeRaw === 'dark' || themeRaw === 'light' ? themeRaw : d.theme,
    themes, overrides: { ...themes[active].colors },
    accentNeighborAngle: themes[active].accentNeighborAngle,
    speed: oneOf(pick('speed', 'appearance.transitionSpeed'), ['0.5x', '1x', '2x', 'off'], '1x'),
    glassIntensity: clampGlassIntensity(pick('glassIntensity', 'appearance.glassIntensity')),
    backdrop: boolOr(pick('backdrop', 'appearance.micaBackground'), d.backdrop),
    baseFontSize: clampBaseFontSize(pick('baseFontSize', 'appearance.baseFontSize')),
    language,
    presetId: themes[active].presetId,
    fontFamily: themes[active].fontFamily,
    phaseImageSpeed: clampPhaseImageSpeed(pick('phaseImageSpeed', 'appearance.phaseImageSpeed')),
    launchOnStartup: boolOr(pick('launchOnStartup'), d.launchOnStartup),
    reopenLastProject: boolOr(pick('reopenLastProject'), d.reopenLastProject),
    watchFiles: boolOr(pick('watchFiles'), d.watchFiles),
    watchedFolders: Array.isArray(folders)
      ? folders.filter((f): f is string => typeof f === 'string' && f.trim().length > 0).slice(0, 32)
      : [],
    titleBarNoticeHistoryLimit: clampNum(
      pick('titleBarNoticeHistoryLimit', 'shell.titleBarNoticeHistoryLimit'), 1, 512, 128),
    tipsEnabled: boolOr(pick('tipsEnabled', 'shell.tipsEnabled'), true),
    tipsIntervalMinutes: clampNum(pick('tipsIntervalMinutes', 'shell.tipsIntervalMinutes'), 1, 120, 5),
    dragHints: boolOr(pick('dragHints', 'shell.dragHints'), true),
    showReleaseNotesAfterUpdate: boolOr(
      pick('showReleaseNotesAfterUpdate', 'updates.showReleaseNotesAfterUpdate'), true),
    seenReleaseNotesVersion: strOr(pick('seenReleaseNotesVersion'), ''),
    openCdeWorkbookAfterExport: boolOr(
      pick('openCdeWorkbookAfterExport', 'exporting.openCdeWorkbookAfterExport'), true),
    cachePackageLimitGb: clampCacheLimitGb(pick('cachePackageLimitGb', 'cache.packageLimitGb'), 2),
    cacheNetworkLimitGb: clampCacheLimitGb(pick('cacheNetworkLimitGb', 'cache.networkLimitGb'), 1),
    customBlockMaxDepth: clampNum(
      pick('customBlockMaxDepth', 'rendering.customBlockMaxDepth'), 1, 128, 32),
    customBlockMaxNodes: clampNum(
      pick('customBlockMaxNodes', 'rendering.customBlockMaxNodes'), 1000, 100000, 10000),
    autoSave: boolOr(pick('autoSave', 'workspace.autoSave'), true),
    autoSaveIntervalSeconds: clampNum(
      pick('autoSaveIntervalSeconds', 'workspace.autoSaveIntervalSeconds'), 5, 300, 30),
    structureTreeSelectionBehavior: oneOf(
      pick('structureTreeSelectionBehavior', 'workspace.structureTreeSelectionBehavior'),
      ['none', 'expand', 'expand-exclusive'], 'expand-exclusive'),
    structureTreeScrollToSelection: boolOr(
      pick('structureTreeScrollToSelection', 'workspace.structureTreeScrollToSelection'), true),
    dataTableFieldMenuMode: oneOf(
      pick('dataTableFieldMenuMode', 'workspace.dataTableFieldMenuMode'),
      ['category', 'expanded'], 'category'),
    hideDotFiles: boolOr(pick('hideDotFiles', 'workspace.hideDotFiles'), true),
    showWelcomeBackground: boolOr(pick('showWelcomeBackground', 'workspace.showWelcomeBackground'), true),
    showSelectionPositionOnMove: boolOr(
      pick('showSelectionPositionOnMove', 'workspace.showSelectionPositionOnMove'), true),
    showSelectionSizeOnResize: boolOr(
      pick('showSelectionSizeOnResize', 'workspace.showSelectionSizeOnResize'), true),
    alignmentSnappingEnabledByDefault: boolOr(
      pick('alignmentSnappingEnabledByDefault', 'workspace.alignmentSnappingEnabledByDefault'), true),
    historyEntryLimit: clampHistoryEntryLimit(pick('historyEntryLimit', 'workspace.historyEntryLimit')),
    cdeDotGridSpacingMm: typeof dotGridRaw === 'number' && [0, 2.5, 5, 10].includes(dotGridRaw)
      ? dotGridRaw : 5,
    publisherKey: normalizePublisherKey(pick('publisherKey', 'identity.publisherKey')),
    committerName: committerField(pick('committerName', 'versionControl.committerName')),
    committerEmail: committerField(pick('committerEmail', 'versionControl.committerEmail')),
    createInitialCommit: boolOr(pick('createInitialCommit', 'versionControl.createInitialCommit'), true),
    networkMode: oneOf(pick('networkMode', 'network.mode'), ['deny', 'allow-all', 'allowlist'], 'deny'),
    allowedHosts: normalizeHosts(pick('allowedHosts', 'network.allowedHosts', 'network.hosts')),
  };
}

/** Patch helper: every change goes through normalize so clamps always hold. */
export function patchSettings(current: SettingsState, patch: Partial<SettingsState>): SettingsState {
  let themes = patch.themes ?? current.themes;
  if (!patch.themes && ('overrides' in patch || 'fontFamily' in patch || 'accentNeighborAngle' in patch || 'presetId' in patch)) {
    const id = (patch.theme ?? current.theme) === 'light' ? 'light' : 'dark';
    const base = themes[id];
    themes = { ...themes, [id]: {
      ...base, colors: patch.overrides ?? base.colors, fontFamily: patch.fontFamily ?? base.fontFamily,
      accentNeighborAngle: patch.accentNeighborAngle ?? base.accentNeighborAngle, presetId: patch.presetId ?? '',
    } };
  }
  return normalizeSettings({ ...current, ...patch, themes });
}
