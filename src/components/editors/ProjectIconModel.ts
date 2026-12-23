/**
 * ProjectIconModel — standalone typed model for the native project-icon editors.
 *
 * Port of the Vue model in features/workspace/model/projectIcons.ts plus the
 * registry document codec and the property-panel projection. Pure data only:
 * no DOM, no file reads, no locale. File facts and asset resolution arrive
 * through the ports below; the host resolves tint/pixelated the same way the
 * Vue catalog did (createProjectIconPreviewStyle) and hands components
 * read-only catalog projections.
 */

export const projectIconKeyPattern = /^[a-z0-9][a-z0-9._-]*$/;
export const projectIconSourcePattern = /\.(?:svg|png|jpe?g|webp)$/i;
export const projectIconVectorPattern = /\.svg$/i;
export const PROJECT_ICON_FILE_EXTENSIONS = ['svg', 'png', 'jpg', 'jpeg', 'webp'] as const;
export const DEFAULT_PROJECT_ICON_DIRECTORY = 'icons';
export const PROJECT_ICON_TINTS = ['context', 'original'] as const;
export const MAX_PROJECT_ICON_SPRITE_CELLS = 4096;
/** A raster cell at most this many pixels on its short side counts as pixel art. */
export const PIXEL_ART_SHORT_SIDE = 32;

export type ProjectIconTint = (typeof PROJECT_ICON_TINTS)[number];
export type ProjectIconCrop = { x: number; y: number; w: number; h: number };
export type ProjectIconSize = { width: number; height: number };

export type ProjectIcon = {
  iconKey: string;
  name: string;
  source: string;
  tint: ProjectIconTint;
  pixelated?: boolean;
  crop?: ProjectIconCrop;
  imageWidth?: number;
  imageHeight?: number;
};

export type ProjectIconSeries = {
  name: string;
  key: string;
  icons: readonly ProjectIcon[];
};

export type ProjectIconKeyConflict =
  | { kind: 'series'; seriesIndex: number; key: string }
  | { kind: 'icon'; seriesIndex: number; iconIndex: number; key: string };

export type ProjectIconRegistryDocument = {
  iconSeries?: readonly ProjectIconSeries[];
};

/** Read-only projection the host publishes per icon: the element carries its measured file size when known. */
export type ProjectIconCatalogEntry = ProjectIcon & {
  seriesKey: string;
  src: string;
  fileSize?: ProjectIconSize;
};

export type ProjectIconImport = {
  sourcePath: string;
  iconKey: string;
  name: string;
  crop?: ProjectIconCrop;
};

export type ProjectIconRegistrationRequest = {
  name: string;
  key: string;
  icons: readonly ProjectIconImport[];
};

export type ProjectIconSetSettingsRequest = { name: string };

export type * from './ProjectIconPorts';
import type { ProjectIconIssue } from './ProjectIconPorts';

export type ProjectIconIntent =
  | { type: 'series-selected'; seriesKey: string }
  | { type: 'icon-selection-changed'; seriesKey: string; indexes: readonly number[] }
  | { type: 'series-updated'; series: readonly ProjectIconSeries[] }
  | { type: 'series-remove-requested'; seriesKey: string }
  | { type: 'add-icons-requested'; seriesKey: string }
  | { type: 'leading-action'; actionKey: string }
  | { type: 'filter-changed'; query: string }
  | { type: 'tile-size-changed'; tileSize: number }
  | { type: 'create-collection-requested' }
  | { type: 'import-progress'; completed: number; total: number; title: string }
  | { type: 'can-save-changed'; canSave: boolean };

const DEFAULT_PROJECT_ICON_TINT: ProjectIconTint = 'context';

/**
 * Slug without the pinyin transliteration the Vue build uses (no new deps):
 * NFKD + strip diacritics, keep [a-z0-9._-], other letters/numbers become
 * "-u<hex>-", everything else "-". CJK input therefore slugs to -uXXXX- forms.
 */
export function toKeySlug(value: string, fallback = 'item'): string {
  const text = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
  let candidate = '';
  for (const character of text) {
    if (/[a-z0-9._-]/.test(character)) candidate += character;
    else if (/\p{Letter}|\p{Number}/u.test(character)) {
      candidate += '-u' + (character.codePointAt(0) ?? 0).toString(16) + '-';
    } else candidate += '-';
  }
  const normalized = candidate.replace(/-+/g, '-').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  return normalized || fallback;
}

export function createAvailableKey(
  value: string,
  existingKeys: Iterable<string>,
  fallback = 'item',
): string {
  const base = toKeySlug(value, fallback);
  const taken = new Set(Array.from(existingKeys, key => key.toLocaleLowerCase()));
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate.toLocaleLowerCase())) {
    candidate = base + '-' + suffix;
    suffix += 1;
  }
  return candidate;
}

export function createAvailableProjectIconKey(
  base: string,
  icons: readonly { iconKey: string }[],
): string {
  return createAvailableKey(base, icons.map(icon => icon.iconKey), 'icon');
}

export function createAvailableProjectIconSeriesKey(
  base: string,
  seriesList: readonly ProjectIconSeries[],
): string {
  const stem = base.replace(projectIconSourcePattern, '');
  return createAvailableKey(stem, seriesList.map(series => series.key), 'icons');
}

export function isRasterProjectIconSource(source: string): boolean {
  return !projectIconVectorPattern.test(source);
}

export function normalizeProjectIconSource(value: string): string | null {
  const source = value.trim();
  return source && !source.includes('\\') && projectIconSourcePattern.test(source) ? source : null;
}

export function projectIconIdentity(seriesKey: string, iconKey: string): string {
  return seriesKey.toLowerCase() + '\u0000' + iconKey.toLowerCase();
}

export function fileNameOf(path: string): string {
  const segments = path.replace(/\\/g, '/').split('/');
  return segments[segments.length - 1] ?? path;
}

export function fileStemOf(path: string): string {
  return fileNameOf(path).replace(projectIconSourcePattern, '');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseProjectIconCrop(value: unknown): ProjectIconCrop | null {
  if (!isRecord(value)) return null;
  const { x, y, w, h } = value;
  const coord = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
  const extent = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;
  return coord(x) && coord(y) && extent(w) && extent(h) ? { x, y, w, h } : null;
}

function parseProjectIcon(
  icon: Record<string, unknown>,
  iconKey: unknown,
  source: unknown,
): ProjectIcon | null {
  if (typeof iconKey !== 'string' || !projectIconKeyPattern.test(iconKey)) return null;
  if (typeof icon.name !== 'string' || typeof source !== 'string') return null;
  const normalized = normalizeProjectIconSource(source);
  if (!normalized) return null;
  if (icon.pixelated !== undefined && typeof icon.pixelated !== 'boolean') return null;
  const base = { iconKey, name: icon.name, source: normalized };
  if (!isRasterProjectIconSource(normalized)) {
    const tint = icon.tint === 'original' || icon.tint === 'context' ? icon.tint : DEFAULT_PROJECT_ICON_TINT;
    return { ...base, tint };
  }
  const crop = icon.crop === undefined ? undefined : parseProjectIconCrop(icon.crop);
  if (crop === null) return null;
  return {
    ...base,
    tint: 'original',
    ...(icon.pixelated !== undefined ? { pixelated: icon.pixelated } : {}),
    ...(crop ? { crop } : {}),
  };
}

export function parseProjectIconSeries(value: unknown): ProjectIconSeries[] | null {
  if (!Array.isArray(value)) return null;
  const result: ProjectIconSeries[] = [];
  for (const candidate of value) {
    if (!isRecord(candidate)) return null;
    if (typeof candidate.name !== 'string' || candidate.name.trim() === '') return null;
    if (typeof candidate.key !== 'string' || !projectIconKeyPattern.test(candidate.key)) return null;
    if (!Array.isArray(candidate.icons)) return null;
    const icons: ProjectIcon[] = [];
    for (const icon of candidate.icons) {
      if (!isRecord(icon)) return null;
      // Native aggregates retain the on-disk manifest's "key"; the editor uses "iconKey".
      const parsed = parseProjectIcon(icon, icon.iconKey ?? icon.key, icon.source);
      if (!parsed) return null;
      icons.push(parsed);
    }
    result.push({ name: candidate.name.trim(), key: candidate.key, icons });
  }
  return result;
}

export function parseProjectIconRegistry(value: unknown): ProjectIconRegistryDocument | null {
  if (!isRecord(value)) return null;
  if (value.iconSeries === undefined) return {};
  const iconSeries = parseProjectIconSeries(value.iconSeries);
  if (!iconSeries) return null;
  return iconSeries.length > 0 ? { iconSeries } : {};
}

export function parseProjectIconRegistryText(content: string): ProjectIconRegistryDocument | null {
  try {
    return parseProjectIconRegistry(JSON.parse(content) as unknown);
  } catch {
    return null;
  }
}

export function serializeProjectIconRegistry(document: ProjectIconRegistryDocument): string {
  const normalized = parseProjectIconRegistry(document);
  if (!normalized) throw new Error('Invalid project icon registry');
  return JSON.stringify(normalized, null, 2);
}

function collectDuplicateLocations<T>(entries: readonly T[], keyOf: (entry: T) => string): number[] {
  const byKey = new Map<string, number[]>();
  entries.forEach((entry, index) => {
    const identity = keyOf(entry).toLocaleLowerCase();
    const locations = byKey.get(identity);
    if (locations) locations.push(index);
    else byKey.set(identity, [index]);
  });
  return [...byKey.values()].filter(locations => locations.length > 1).flat();
}

export function findProjectIconKeyConflicts(
  seriesList: readonly ProjectIconSeries[] | null | undefined,
): ProjectIconKeyConflict[] {
  const series = seriesList ?? [];
  const conflicts: ProjectIconKeyConflict[] = collectDuplicateLocations(series, item => item.key)
    .map(seriesIndex => ({ kind: 'series' as const, seriesIndex, key: series[seriesIndex]!.key }));
  series.forEach((item, seriesIndex) => {
    conflicts.push(...collectDuplicateLocations(item.icons, icon => icon.iconKey)
      .map(iconIndex => ({ kind: 'icon' as const, seriesIndex, iconIndex, key: item.icons[iconIndex]!.iconKey })));
  });
  return conflicts;
}

export function duplicateProjectIcon(series: ProjectIconSeries, index: number): ProjectIconSeries {
  const source = series.icons[index];
  if (!source) return series;
  const duplicate: ProjectIcon = { ...source, iconKey: createAvailableProjectIconKey(source.iconKey, series.icons) };
  const icons = [...series.icons];
  icons.splice(index + 1, 0, duplicate);
  return { ...series, icons };
}

/** The icon's own size: its crop's, else the measured file's. */
export function projectIconOwnSize(
  icon: { crop?: ProjectIconCrop },
  fileSize?: ProjectIconSize,
): ProjectIconSize | undefined {
  return icon.crop ? { width: icon.crop.w, height: icon.crop.h } : fileSize;
}

/** Where to sample the file to get exactly the icon, in file pixels. */
export function projectIconSourceRect(
  icon: { crop?: ProjectIconCrop },
  fileSize: ProjectIconSize,
): ProjectIconCrop {
  return icon.crop ?? { x: 0, y: 0, w: fileSize.width, h: fileSize.height };
}

export function projectIconGridCellSizes(length: number): number[] {
  const sizes: number[] = [];
  for (let size = 4; size <= length; size += 1) {
    if (length % size === 0 && length / size <= 64) sizes.push(size);
  }
  return sizes.length > 0 ? sizes : [Math.max(1, length)];
}

const COMMON_SPRITE_CELLS = [32, 16, 64, 24, 48, 128, 8, 12, 20, 40];

export function guessProjectIconGridCell(sheet: ProjectIconSize): ProjectIconSize {
  const widths = projectIconGridCellSizes(sheet.width);
  const heights = projectIconGridCellSizes(sheet.height);
  const shared = widths.filter(size => heights.includes(size));
  const square = COMMON_SPRITE_CELLS.find(size => shared.includes(size)) ?? shared[shared.length - 1];
  if (square !== undefined) return { width: square, height: square };
  const best = (sizes: number[]) => COMMON_SPRITE_CELLS.find(size => sizes.includes(size)) ?? sizes[sizes.length - 1]!;
  return { width: best(widths), height: best(heights) };
}

export function projectIconGridCells(sheet: ProjectIconSize, cell: ProjectIconSize): ProjectIconCrop[] {
  if (!Number.isInteger(cell.width) || !Number.isInteger(cell.height) || cell.width < 1 || cell.height < 1) {
    return [];
  }
  const columns = Math.floor(sheet.width / cell.width);
  const rows = Math.floor(sheet.height / cell.height);
  if (columns * rows > MAX_PROJECT_ICON_SPRITE_CELLS) return [];
  return Array.from({ length: columns * rows }, (_, index) => ({
    x: (index % columns) * cell.width,
    y: Math.floor(index / columns) * cell.height,
    w: cell.width,
    h: cell.height,
  }));
}

export type ProjectIconMoveDirection = 'top' | 'up' | 'down' | 'bottom';

function validIndexes(series: ProjectIconSeries, indexes: readonly number[]): number[] {
  return [...new Set(indexes)]
    .filter(index => Number.isInteger(index) && index >= 0 && index < series.icons.length)
    .sort((a, b) => a - b);
}

export function removeProjectIcons(
  series: ProjectIconSeries,
  indexes: readonly number[],
): { series: ProjectIconSeries; selection: number[] } | null {
  const selected = validIndexes(series, indexes);
  if (selected.length === 0) return null;
  const drop = new Set(selected);
  const icons = series.icons.filter((_, index) => !drop.has(index));
  return {
    series: { ...series, icons },
    selection: icons.length ? [Math.min(selected[0]!, icons.length - 1)] : [],
  };
}

/** Null when the move changes nothing, so callers emit nothing — matching the Vue workspace. */
export function moveProjectIcons(
  series: ProjectIconSeries,
  indexes: readonly number[],
  direction: ProjectIconMoveDirection,
): { series: ProjectIconSeries; selection: number[] } | null {
  const selected = validIndexes(series, indexes);
  if (selected.length === 0) return null;
  const chosen = new Set(selected);
  if (direction === 'top' || direction === 'bottom') {
    const picked = selected.map(index => series.icons[index]!);
    const rest = series.icons.filter((_, index) => !chosen.has(index));
    const icons = direction === 'top' ? [...picked, ...rest] : [...rest, ...picked];
    const start = direction === 'top' ? 0 : rest.length;
    const selection = selected.map((_, i) => start + i);
    if (selection.every((index, i) => index === selected[i])) return null;
    return { series: { ...series, icons }, selection };
  }
  const icons = [...series.icons];
  const moving = new Set(selected);
  const swap = (a: number, b: number) => {
    const tmp = icons[a]!;
    icons[a] = icons[b]!;
    icons[b] = tmp;
  };
  if (direction === 'up') {
    for (let index = 1; index < icons.length; index += 1) {
      if (!moving.has(index) || moving.has(index - 1)) continue;
      swap(index - 1, index);
      moving.delete(index);
      moving.add(index - 1);
    }
  } else {
    for (let index = icons.length - 2; index >= 0; index -= 1) {
      if (!moving.has(index) || moving.has(index + 1)) continue;
      swap(index, index + 1);
      moving.delete(index);
      moving.add(index + 1);
    }
  }
  const selection = [...moving].sort((a, b) => a - b);
  if (selection.every((index, i) => index === selected[i])) return null;
  return { series: { ...series, icons }, selection };
}

export function deriveFileIcons(
  paths: readonly string[],
  reservedIconKeys: readonly { iconKey: string }[],
): ProjectIconImport[] {
  const taken: { iconKey: string }[] = [...reservedIconKeys];
  return paths.map(path => {
    const name = fileStemOf(path) || 'Icon';
    const icon: ProjectIconImport = {
      sourcePath: path,
      iconKey: createAvailableProjectIconKey(name, taken),
      name,
    };
    taken.push({ iconKey: icon.iconKey });
    return icon;
  });
}

export function deriveSpriteIcons(
  sheetPath: string,
  sheet: ProjectIconSize,
  cell: ProjectIconSize,
  reservedIconKeys: readonly { iconKey: string }[],
): ProjectIconImport[] {
  const stem = fileStemOf(sheetPath) || 'Icon';
  const taken = new Set(reservedIconKeys.map(icon => icon.iconKey.toLocaleLowerCase()));
  return projectIconGridCells(sheet, cell).map((crop, index) => {
    const name = stem + ' ' + (index + 1);
    const base = toKeySlug(name, 'icon');
    let iconKey = base;
    for (let suffix = 2; taken.has(iconKey.toLocaleLowerCase()); suffix += 1) iconKey = base + '-' + suffix;
    taken.add(iconKey.toLocaleLowerCase());
    return { sourcePath: sheetPath, iconKey, name, crop };
  });
}

export type ProjectIconPropertyKey =
  | 'iconKey' | 'name' | 'kind' | 'file' | 'size' | 'tint' | 'pixelated'
  | 'cropped' | 'cropX' | 'cropY' | 'cropW' | 'cropH';

export type ProjectIconPropertyField = {
  key: ProjectIconPropertyKey;
  category: 'identity' | 'file' | 'appearance' | 'crop';
  labelKey: string;
  value: string | boolean;
  mixed: boolean;
  readonly?: boolean;
  options?: readonly { value: string; labelKey: string }[];
  min?: number;
};

export type ProjectIconPropertyProjection = {
  titleIconCount: number;
  single: boolean;
  fields: readonly ProjectIconPropertyField[];
};

export type ProjectIconKind = 'vector' | 'raster';

export function projectIconKind(icon: ProjectIcon): ProjectIconKind {
  return isRasterProjectIconSource(icon.source) ? 'raster' : 'vector';
}

const CROP_FIELDS: Record<'cropX' | 'cropY' | 'cropW' | 'cropH', keyof ProjectIconCrop> = {
  cropX: 'x', cropY: 'y', cropW: 'w', cropH: 'h',
};

/**
 * One projection for the whole selection: shared fields show their value,
 * disagreed fields are mixed, identity/crop fields appear only for a single
 * icon, and tint (vector) / pixelated (raster) appear only when every icon
 * is of that kind. Labels stay as locale keys; sizes are read by the caller.
 */
export function createProjectIconPropertyProjection(
  icons: readonly ProjectIcon[],
  readSize: (icon: ProjectIcon) => ProjectIconSize | undefined,
): ProjectIconPropertyProjection | null {
  const first = icons[0];
  if (!first) return null;
  const single = icons.length === 1 ? first : null;
  const sharedText = (read: (icon: ProjectIcon) => string): { value: string; mixed: boolean } => {
    const value = read(first);
    return icons.every(icon => read(icon) === value) ? { value, mixed: false } : { value: '', mixed: true };
  };
  const fields: ProjectIconPropertyField[] = [];
  if (single) {
    fields.push({ key: 'iconKey', category: 'identity', labelKey: 'projectConfig.icons.referenceName',
      value: single.iconKey, mixed: false });
    fields.push({ key: 'name', category: 'identity', labelKey: 'projectConfig.icons.iconName', value: single.name, mixed: false });
  }
  const fact = (key: ProjectIconPropertyKey, labelKey: string, read: (icon: ProjectIcon) => string) => {
    const { value, mixed } = sharedText(read);
    fields.push({ key, category: 'file', labelKey, value, mixed, readonly: true });
  };
  fact('kind', 'projectConfig.icons.kind', icon => 'projectConfig.icons.kinds.' + projectIconKind(icon));
  fact('file', 'projectConfig.icons.file', icon => fileNameOf(icon.source));
  fact('size', 'projectConfig.icons.size', icon => {
    const size = projectIconOwnSize(icon, readSize(icon));
    return size ? size.width + ' × ' + size.height : '…';
  });
  if (icons.every(icon => !isRasterProjectIconSource(icon.source))) {
    const { value, mixed } = sharedText(icon => icon.tint);
    fields.push({
      key: 'tint', category: 'appearance', labelKey: 'projectConfig.icons.tint', value, mixed,
      options: PROJECT_ICON_TINTS.map(tint => ({
        value: tint, labelKey: 'projectConfig.icons.tint' + (tint === 'context' ? 'Context' : 'Original'),
      })),
    });
  } else if (icons.every(icon => isRasterProjectIconSource(icon.source))) {
    const { value, mixed } = sharedText(icon => String(icon.pixelated === true));
    fields.push({ key: 'pixelated', category: 'appearance', labelKey: 'projectConfig.icons.pixelated', value: value === 'true', mixed });
  }
  if (single && isRasterProjectIconSource(single.source)) {
    fields.push({ key: 'cropped', category: 'crop', labelKey: 'projectConfig.icons.cropEnabled',
      value: Boolean(single.crop), mixed: false });
  }
  if (single?.crop) {
    (Object.entries(CROP_FIELDS) as [ProjectIconPropertyKey, keyof ProjectIconCrop][]).forEach(([key, part]) => {
      fields.push({
        key, category: 'crop', labelKey: 'projectConfig.icons.crop.' + part,
        value: String(single.crop![part]), mixed: false, min: part === 'w' || part === 'h' ? 1 : 0,
      });
    });
  }
  return { titleIconCount: icons.length, single: single !== null, fields };
}

/**
 * One property edit applied to one icon; a value the field cannot hold leaves
 * the icon unchanged. Turning cropping on starts from the whole file.
 */
export function applyProjectIconProperty(
  icon: ProjectIcon,
  fieldKey: ProjectIconPropertyKey,
  value: unknown,
  fileSize?: ProjectIconSize,
): ProjectIcon {
  if (fieldKey === 'cropped') {
    if (value !== true && value !== 'true') {
      if (!icon.crop) return icon;
      const { crop: _crop, ...rest } = icon;
      return rest;
    }
    return icon.crop || !fileSize || !isRasterProjectIconSource(icon.source)
      ? icon
      : { ...icon, crop: projectIconSourceRect(icon, fileSize) };
  }
  if (fieldKey === 'iconKey') return { ...icon, iconKey: String(value) };
  if (fieldKey === 'name') return { ...icon, name: String(value) };
  if (fieldKey === 'tint') return value === 'original' || value === 'context' ? { ...icon, tint: value } : icon;
  if (fieldKey === 'pixelated') return { ...icon, pixelated: value === true || value === 'true' };
  if (fieldKey in CROP_FIELDS && icon.crop) {
    const part = CROP_FIELDS[fieldKey as keyof typeof CROP_FIELDS];
    const number = Number(value);
    const least = part === 'w' || part === 'h' ? 1 : 0;
    return Number.isInteger(number) && number >= least ? { ...icon, crop: { ...icon.crop, [part]: number } } : icon;
  }
  return icon;
}

export function projectIconKeyConflictsToIssues(
  seriesList: readonly ProjectIconSeries[],
  conflicts: readonly ProjectIconKeyConflict[],
  texts: {
    seriesLocation: (name: string) => string; iconLocation: (series: string, icon: string) => string;
    seriesIssue: (key: string) => string; iconIssue: (key: string) => string;
  },
): ProjectIconIssue[] {
  return conflicts.map(conflict => {
    const series = seriesList[conflict.seriesIndex];
    const icon = conflict.kind === 'icon' ? series?.icons[conflict.iconIndex] : undefined;
    return {
      id: 'project-icon-key:' + conflict.kind + ':' + conflict.seriesIndex + ':'
        + (conflict.kind === 'icon' ? conflict.iconIndex : 'series'),
      type: conflict.kind === 'series' ? 'project-icon-registry.series.duplicate-key' : 'project-icon-registry.icon.duplicate-key',
      severity: 'error' as const,
      locationText: conflict.kind === 'series'
        ? texts.seriesLocation(series?.name ?? conflict.key)
        : texts.iconLocation(series?.name ?? '', icon?.name || icon?.iconKey || String(conflict.iconIndex + 1)),
      description: conflict.kind === 'series' ? texts.seriesIssue(conflict.key) : texts.iconIssue(conflict.key),
      navigationToken: {
        protocol: 'icon-registry' as const,
        version: 1 as const,
        target: conflict.kind === 'series'
          ? { kind: 'series-key' as const, seriesIndex: conflict.seriesIndex, key: conflict.key }
          : { kind: 'icon-key' as const, seriesIndex: conflict.seriesIndex, iconIndex: conflict.iconIndex, key: conflict.key },
      },
    };
  });
}
