// Pure model for font specimen identity, slots, ranges, and system-font matching.
// A font is its physical bytes plus scope, face index, and variation axes.
// Display family names are never identity: two different files can share one name.

export type FontWeightSlot = 'light' | 'normal' | 'bold';
export type FontStyleSlot = 'upright' | 'italic';

export interface FontVariationAxis {
  tag: string;
  min: number;
  max: number;
  defaultValue: number;
  value: number;
}

export interface FontFaceIdentity {
  scopeId: string;
  byteDigest: string;
  faceIndex: number;
  axes: readonly FontVariationAxis[];
}

export interface FontFaceFile {
  weight: FontWeightSlot;
  style: FontStyleSlot;
  source: string;
}

export interface FontFaceSpecimenInput {
  file: FontFaceFile;
  identity: FontFaceIdentity;
}

export interface ProjectFontFamily {
  key: string;
  name: string;
  faces: FontFaceFile[];
}

import type { ProjectFontCompositionMember, UnicodeRange } from './ProjectFontRegistryModel';
export type { ProjectFontComposition, ProjectFontCompositionMember, UnicodeRange } from './ProjectFontRegistryModel';

export interface SystemFontFace {
  faceName: string;
  weightClass?: number;
  italic?: boolean;
  styleName?: string;
  path?: string;
  collectionIndex?: number;
  faceIndex?: number;
}

export interface SystemFontFamily {
  name: string;
  faces: SystemFontFace[];
}

export const SPECIMEN_SIZE_TIERS: readonly number[] = [1, 0.5, 0.25];
export const GLYPH_GRID_COLUMNS = 8;
export const GLYPH_GRID_ROWS = 4;
export const DEFAULT_SPECIMEN_BASE_PX = 48;
// Fixed 8x4 glyph probe (32 cells), same probe character set as the native spike.
export const GLYPH_GRID_SAMPLE =
  '天地玄黄宇宙洪荒春江花月夜风山海AaBgQyRz01234567';

export function specimenSizes(basePx: number): number[] {
  const base = basePx > 0 ? basePx : DEFAULT_SPECIMEN_BASE_PX;
  return SPECIMEN_SIZE_TIERS.map(tier => Math.max(1, Math.round(base * tier)));
}

function axisKey(axis: FontVariationAxis): string {
  return axis.tag + '=' + String(axis.value);
}

// Physical identity key: scope + byte digest + face index + sorted variation axes.
export function fontPhysicalKey(identity: FontFaceIdentity): string {
  const axes = [...identity.axes].sort((a, b) => a.tag.localeCompare(b.tag));
  const parts = [identity.scopeId, identity.byteDigest, String(identity.faceIndex)];
  if (axes.length > 0) parts.push(axes.map(axisKey).join(','));
  return parts.join('|');
}

export function samePhysicalFont(a: FontFaceIdentity, b: FontFaceIdentity): boolean {
  return fontPhysicalKey(a) === fontPhysicalKey(b);
}

export function digestPrefix(byteDigest: string, length = 8): string {
  return byteDigest.slice(0, length);
}

export function weightLabelKey(weight: FontWeightSlot): string {
  if (weight === 'light') return 'projectConfig.fonts.weightLight';
  if (weight === 'bold') return 'projectConfig.fonts.weightBold';
  return 'projectConfig.fonts.weightNormal';
}

export function styleLabelKey(style: FontStyleSlot): string {
  return style === 'italic'
    ? 'projectConfig.fonts.styleItalic'
    : 'projectConfig.fonts.styleNormal';
}

export function faceSlotLabelKey(
  weight: FontWeightSlot,
  style: FontStyleSlot,
): { weightKey: string; styleKey: string } {
  return { weightKey: weightLabelKey(weight), styleKey: styleLabelKey(style) };
}

function hexCodePoint(value: number): string {
  return value.toString(16).toUpperCase().padStart(4, '0');
}

export function formatUnicodeRanges(ranges: readonly UnicodeRange[]): string {
  return ranges
    .map(range => 'U+' + hexCodePoint(range.start) + '-' + hexCodePoint(range.end))
    .join(', ');
}

export function formatMemberRanges(member: ProjectFontCompositionMember): string {
  if (!member.ranges || member.ranges.length === 0) return '';
  return formatUnicodeRanges(member.ranges);
}

export function findProjectFont(
  families: readonly ProjectFontFamily[],
  key: string,
): ProjectFontFamily | undefined {
  return families.find(family => family.key === key);
}

export function matchedSystemFamilies(
  families: readonly SystemFontFamily[],
  query: string,
  onlySelected: boolean,
  selectedNames: readonly string[],
): SystemFontFamily[] {
  const needle = query.trim().toLowerCase();
  return families.filter(family => {
    if (onlySelected && !selectedNames.includes(family.name)) return false;
    if (!needle) return true;
    if (family.name.toLowerCase().includes(needle)) return true;
    return family.faces.some(face => face.faceName.toLowerCase().includes(needle));
  });
}

// Preview face preference: regular upright first, then closest to weight 400 upright.
export function systemPreviewFace(family: SystemFontFamily): SystemFontFace | undefined {
  if (family.faces.length === 0) return undefined;
  const score = (face: SystemFontFace): number => {
    const weight = face.weightClass ?? 400;
    return Math.abs(weight - 400) + (face.italic ? 1000 : 0);
  };
  return [...family.faces].sort((a, b) => score(a) - score(b))[0];
}

export function formatAxes(axes: readonly FontVariationAxis[]): string {
  return [...axes]
    .sort((a, b) => a.tag.localeCompare(b.tag))
    .map(axis => axis.tag + '=' + String(axis.value)
      + ' (' + String(axis.min) + '..' + String(axis.max) + ')')
    .join(', ');
}
