// Read-only projections, pure helpers and structured intents for the project
// font registry (.opencard/fonts/fonts.json). Hosts own file/bytes access;
// these helpers never touch the DOM, the filesystem or a document store.

export const PROJECT_FONT_WEIGHTS = ['light', 'normal', 'bold'] as const;
export type ProjectFontWeight = (typeof PROJECT_FONT_WEIGHTS)[number];
export const PROJECT_FONT_WEIGHT_VALUES: Record<ProjectFontWeight, number> = {
  light: 300,
  normal: 400,
  bold: 700,
};
export const PROJECT_FONT_STYLES = ['upright', 'italic'] as const;
export type ProjectFontStyle = (typeof PROJECT_FONT_STYLES)[number];
export type ProjectFontSlotKey =
  | 'light.upright' | 'light.italic'
  | 'normal.upright' | 'normal.italic'
  | 'bold.upright' | 'bold.italic';
export const PROJECT_FONT_SLOT_KEYS: readonly ProjectFontSlotKey[] = [
  'light.upright', 'light.italic', 'normal.upright', 'normal.italic',
  'bold.upright', 'bold.italic',
];
export const PROJECT_FONT_KEY_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
const FONT_SOURCE_PATTERN = /\.(?:woff2?|ttf|otf)$/i;
const MAX_CODE_POINT = 0x10ffff;
const SURROGATE_START = 0xd800;
const SURROGATE_END = 0xdfff;

export type ProjectFontFiles = Partial<Record<ProjectFontWeight,
  Partial<Record<ProjectFontStyle, string>>>>;
export interface ProjectFontFamily {
  key: string;
  name: string;
  files: ProjectFontFiles;
}
export interface UnicodeRange { start: number; end: number }
export interface ProjectFontCompositionMember {
  fontKey: string;
  ranges?: readonly UnicodeRange[];
}
export interface ProjectFontComposition {
  key: string;
  name: string;
  members: readonly ProjectFontCompositionMember[];
}
export interface ProjectFontRegistryDocument {
  families?: readonly ProjectFontFamily[];
  compositions?: readonly ProjectFontComposition[];
}
export interface ProjectFontFileEntry {
  slotKey: ProjectFontSlotKey;
  weight: ProjectFontWeight;
  style: ProjectFontStyle;
  source: string;
  weightValue: number;
}
export type ProjectFontSelection =
  | { kind: 'family'; key: string; family: ProjectFontFamily }
  | { kind: 'composition'; key: string; composition: ProjectFontComposition };
export interface ProjectFontRegistryEntryRow {
  kind: 'family' | 'composition';
  key: string;
  name: string;
  detail: string;
  referenced: boolean;
}
export interface ProjectFontSlotRequest {
  sourcePath: string;
  originalSource?: string;
  collectionIndex?: number;
}
export interface ProjectFontFamilyRegistrationDraft {
  originalKey?: string;
  key: string;
  name: string;
  slots: Partial<Record<ProjectFontSlotKey, ProjectFontSlotRequest>>;
  /** Files whose faces are not known until the native import is confirmed. */
  autoSources?: readonly string[];
  useFamilyName?: boolean;
  generateKey?: boolean;
}
export interface ProjectFontFamilyRegistrationRequest {
  families: ProjectFontFamilyRegistrationDraft[];
}
export interface ProjectFontCompositionRequest {
  originalKey?: string;
  key: string;
  name: string;
  members: ProjectFontCompositionMember[];
}
export interface ProjectFontSystemFamilySource {
  name: string;
  slots: Partial<Record<ProjectFontSlotKey, string | ProjectFontSlotRequest>>;
}
export type ProjectFontRegistryIntent =
  | { type: 'register-family' }
  | { type: 'configure-family'; key: string }
  | { type: 'remove-family'; key: string }
  | { type: 'add-composition' }
  | { type: 'configure-composition'; key: string }
  | { type: 'remove-composition'; key: string }
  | { type: 'submit-registration'; request: ProjectFontFamilyRegistrationRequest }
  | { type: 'submit-composition'; request: ProjectFontCompositionRequest }
  | { type: 'save-repair'; rawText: string };

export function fontSlotKey(weight: ProjectFontWeight, style: ProjectFontStyle):
  ProjectFontSlotKey {
  return (weight + '.' + style) as ProjectFontSlotKey;
}
export function parseFontSlotKey(value: string): { weight: ProjectFontWeight;
  style: ProjectFontStyle } | null {
  const splitAt = value.indexOf('.');
  if (splitAt < 0) return null;
  const weight = value.slice(0, splitAt) as ProjectFontWeight;
  const style = value.slice(splitAt + 1) as ProjectFontStyle;
  if (!PROJECT_FONT_WEIGHTS.includes(weight)) return null;
  if (!PROJECT_FONT_STYLES.includes(style)) return null;
  return { weight, style };
}
export function isValidFontSource(source: string): boolean {
  return FONT_SOURCE_PATTERN.test(source.trim());
}
export function fontSlotSource(family: ProjectFontFamily,
  slotKey: ProjectFontSlotKey): string | undefined {
  const parsed = parseFontSlotKey(slotKey);
  return parsed ? family.files[parsed.weight]?.[parsed.style] : undefined;
}
export function projectFontFileEntries(family: ProjectFontFamily):
  ProjectFontFileEntry[] {
  const entries: ProjectFontFileEntry[] = [];
  for (const weight of PROJECT_FONT_WEIGHTS) {
    for (const style of PROJECT_FONT_STYLES) {
      const source = family.files[weight]?.[style];
      if (source) {
        entries.push({ slotKey: fontSlotKey(weight, style), weight, style, source,
          weightValue: PROJECT_FONT_WEIGHT_VALUES[weight] });
      }
    }
  }
  return entries;
}
export function slugifyFontKey(name: string): string {
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-');
  return slug && /^[a-z0-9]/.test(slug) ? slug : '';
}
export function createAvailableFontKey(name: string,
  taken: readonly string[], fallback: string): string {
  const used = new Set(taken.map(key => key.toLowerCase()));
  const base = slugifyFontKey(name) || fallback;
  if (!used.has(base)) return base;
  for (let index = 2; index < 10000; index += 1) {
    const candidate = base + '-' + index;
    if (!used.has(candidate)) return candidate;
  }
  return base;
}
export function isUniqueFontKey(key: string, taken: readonly string[],
  originalKey?: string): boolean {
  const wanted = key.toLowerCase();
  const original = originalKey?.toLowerCase();
  return !taken.some(candidate => candidate.toLowerCase() === wanted
    && candidate.toLowerCase() !== original);
}
export function referencedFamilyKeys(
  compositions: readonly ProjectFontComposition[]): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const composition of compositions) {
    for (const member of composition.members) keys.add(member.fontKey.toLowerCase());
  }
  return keys;
}
export function buildFontRegistryRows(document: ProjectFontRegistryDocument):
  { families: ProjectFontRegistryEntryRow[]; compositions: ProjectFontRegistryEntryRow[] } {
  const referenced = referencedFamilyKeys(document.compositions ?? []);
  return {
    families: (document.families ?? []).map(family => ({
      kind: 'family' as const, key: family.key, name: family.name,
      detail: projectFontFileEntries(family).length + ' faces',
      referenced: referenced.has(family.key.toLowerCase()),
    })),
    compositions: (document.compositions ?? []).map(composition => ({
      kind: 'composition' as const, key: composition.key, name: composition.name,
      detail: composition.members.length + ' members', referenced: false,
    })),
  };
}
export function normalizeUnicodeRanges(
  ranges: readonly UnicodeRange[] | undefined): UnicodeRange[] | null {
  if (!ranges || ranges.length === 0) return null;
  const pieces: UnicodeRange[] = [];
  for (const range of ranges) {
    if (!Number.isInteger(range.start) || !Number.isInteger(range.end)) return null;
    if (range.start < 0 || range.end > MAX_CODE_POINT) return null;
    if (range.start > range.end) return null;
    if (range.start < SURROGATE_START) {
      pieces.push({ start: range.start, end: Math.min(range.end, SURROGATE_START - 1) });
    }
    if (range.end > SURROGATE_END) {
      pieces.push({ start: Math.max(range.start, SURROGATE_END + 1), end: range.end });
    }
  }
  pieces.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: UnicodeRange[] = [];
  for (const range of pieces) {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end + 1) {
      previous.end = Math.max(previous.end, range.end);
    } else merged.push({ ...range });
  }
  return merged.length ? merged : null;
}
export function formatUnicodeRanges(ranges: readonly UnicodeRange[] | undefined): string {
  if (!ranges?.length) return '';
  const hex = (value: number) => value.toString(16).toUpperCase();
  return ranges.map(range => range.start === range.end
    ? 'U+' + hex(range.start) : 'U+' + hex(range.start) + '-' + hex(range.end)).join(', ');
}
export type UnicodeRangeParseResult =
  | { ok: true; ranges: UnicodeRange[] }
  | { ok: false; error: string };
export function parseUnicodeRanges(text: string): UnicodeRangeParseResult {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, ranges: [] };
  const ranges: UnicodeRange[] = [];
  for (const part of trimmed.split(',')) {
    const match = /^U\+([0-9A-Fa-f]{1,6})(?:-([0-9A-Fa-f]{1,6}))?$/.exec(part.trim());
    if (!match) return { ok: false, error: 'Invalid range: ' + part.trim() };
    const start = parseInt(match[1], 16);
    const end = match[2] ? parseInt(match[2], 16) : start;
    ranges.push({ start, end });
  }
  const normalized = normalizeUnicodeRanges(ranges);
  if (ranges.length && !normalized) return { ok: false, error: 'Invalid ranges' };
  return { ok: true, ranges: normalized ?? [] };
}
export function rangesFromCharacters(text: string): UnicodeRange[] {
  const points = Array.from(text).map(char => char.codePointAt(0) ?? 0)
    .filter(point => point >= 0 && point <= MAX_CODE_POINT
      && (point < SURROGATE_START || point > SURROGATE_END)).sort((a, b) => a - b);
  const ranges: UnicodeRange[] = [];
  for (const point of points) {
    const previous = ranges[ranges.length - 1];
    if (previous && point <= previous.end + 1) previous.end = Math.max(previous.end, point);
    else ranges.push({ start: point, end: point });
  }
  return ranges;
}
export interface UnicodeRangePreset { key: string; label: string; ranges: UnicodeRange[] }
export const UNICODE_RANGE_PRESETS: readonly UnicodeRangePreset[] = [
  { key: 'latin', label: 'Latin', ranges: [{ start: 0x0000, end: 0x024f }] },
  { key: 'cjk', label: 'CJK', ranges: [
    { start: 0x3400, end: 0x4dbf }, { start: 0x4e00, end: 0x9fff },
    { start: 0xf900, end: 0xfaff }] },
  { key: 'kana', label: 'Kana', ranges: [
    { start: 0x3040, end: 0x30ff }, { start: 0x31f0, end: 0x31ff }] },
  { key: 'hangul', label: 'Hangul', ranges: [
    { start: 0x1100, end: 0x11ff }, { start: 0x3130, end: 0x318f },
    { start: 0xac00, end: 0xd7af }] },
];
export function moveCompositionMember<T>(members: readonly T[], index: number,
  toIndex: number): T[] {
  const next = [...members];
  if (index < 0 || index >= next.length) return next;
  const target = Math.max(0, Math.min(next.length - 1, toIndex));
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
}
export function slotFallbackSource(
  slots: Partial<Record<ProjectFontSlotKey, string>>, slotKey: ProjectFontSlotKey): string {
  const parsed = parseFontSlotKey(slotKey);
  if (!parsed) return '';
  const other: ProjectFontStyle = parsed.style === 'italic' ? 'upright' : 'italic';
  for (const style of [parsed.style, other] as const) {
    let best: { source: string; distance: number } | null = null;
    for (const weight of PROJECT_FONT_WEIGHTS) {
      const source = slots[fontSlotKey(weight, style)];
      if (!source) continue;
      const distance = Math.abs(PROJECT_FONT_WEIGHT_VALUES[weight]
        - PROJECT_FONT_WEIGHT_VALUES[parsed.weight]);
      if (!best || distance < best.distance) best = { source, distance };
    }
    if (best) return best.source;
  }
  return '';
}
export function validateFontFamilyDraft(draft: { key: string; name: string;
  slots: Partial<Record<ProjectFontSlotKey, string>>; autoSources?: readonly string[] }, takenKeys: readonly string[],
  originalKey?: string): string {
  const sources = [...Object.values(draft.slots), ...(draft.autoSources ?? [])];
  if (!sources.some(Boolean)) return 'Choose at least one font file';
  if (!draft.name.trim()) return 'Name is required';
  if (!PROJECT_FONT_KEY_PATTERN.test(draft.key)) return 'Invalid key';
  if (!isUniqueFontKey(draft.key, takenKeys, originalKey)) return 'Key already exists';
  for (const source of sources) {
    if (source && !isValidFontSource(source) && !/\.[to]tc$/i.test(source)) return 'Invalid font file: ' + source;
  }
  return '';
}
export function validateCompositionDraft(draft: { key: string; name: string;
  members: readonly ProjectFontCompositionMember[] }, takenKeys: readonly string[],
  originalKey?: string): string {
  if (!draft.name.trim()) return 'Name is required';
  if (!PROJECT_FONT_KEY_PATTERN.test(draft.key)) return 'Invalid key';
  if (!isUniqueFontKey(draft.key, takenKeys, originalKey)) return 'Key already exists';
  if (!draft.members.length) return 'Add at least one member';
  for (const member of draft.members) {
    if (member.ranges?.length && !normalizeUnicodeRanges(member.ranges)) {
      return 'Invalid unicode ranges';
    }
  }
  return '';
}
export function fontFamilyFromDraft(draft: ProjectFontFamilyRegistrationDraft):
  ProjectFontFamily {
  const files: ProjectFontFiles = {};
  for (const slotKey of PROJECT_FONT_SLOT_KEYS) {
    const request = draft.slots[slotKey];
    if (!request?.sourcePath) continue;
    const parsed = parseFontSlotKey(slotKey);
    if (!parsed) continue;
    const bucket = files[parsed.weight] ?? {};
    bucket[parsed.style] = request.sourcePath;
    files[parsed.weight] = bucket;
  }
  return { key: draft.key, name: draft.name, files };
}
