/**
 * Export profile schema (TSX copy of the persisted .opencard/exports/*.json
 * shape). One profile per file, no central manifest. TSX only edits drafts;
 * the native host owns plan computation, rendering and writing files.
 */
export const EXPORT_PAPER_SIZES = {
  a3: [297, 420],
  a4: [210, 297],
  a5: [148, 210],
  b5: [176, 250],
  letter: [215.9, 279.4],
  legal: [215.9, 355.6],
  tabloid: [279.4, 431.8],
} as const;

export type ExportPaperSizeKey = keyof typeof EXPORT_PAPER_SIZES;
export type ExportPaperSize = ExportPaperSizeKey | 'custom';
export type ExportSelection = 'instances' | 'blueprint' | 'blueprint-and-instances';
export type ExportFaces = 'front' | 'back' | 'both';
export type ExportRuleKind = 'images' | 'pdf' | 'objects';
export type ExportOrientation = 'portrait' | 'landscape';
export type ExportOrientationMode = 'auto' | 'manual';

export const EXPORT_PAGE_REGIONS = [
  'lt', 'ct', 'rt', 'lc', 'cc', 'rc', 'lb', 'cb', 'rb',
] as const;
export type ExportPageRegion = (typeof EXPORT_PAGE_REGIONS)[number];
export const EXPORT_REGION_LABELS: Record<ExportPageRegion, string> = {
  lt: 'Top left', ct: 'Top center', rt: 'Top right',
  lc: 'Middle left', cc: 'Center', rc: 'Middle right',
  lb: 'Bottom left', cb: 'Bottom center', rb: 'Bottom right',
};

export type ExportRegion = {
  content: string;
  textAlign: 'start' | 'center' | 'end' | 'justify';
  verticalAlign: 'top' | 'center' | 'bottom';
};

export function createExportRegion(region: ExportPageRegion): ExportRegion {
  const textAlign = ({ l: 'start', c: 'center', r: 'end' } as const)[region[0] as 'l' | 'c' | 'r'];
  return { content: '', textAlign, verticalAlign: 'center' };
}

export type ExportPaper = {
  size: ExportPaperSize;
  width: number;
  height: number;
  orientation: ExportOrientation;
  orientationMode: ExportOrientationMode;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  gapX: number;
  gapY: number;
  columns: number;
  rows: number;
  placement: 'center' | 'top-left' | 'distribute';
  cropMarks: boolean;
  duplex: 'none' | 'long-edge' | 'short-edge';
  regions: Partial<Record<ExportPageRegion, ExportRegion>>;
};

export type ExportImagesRule = {
  kind: 'images';
  fileName: string;
  format: 'png' | 'jpeg';
  quality: number;
  dpi: number;
  faces: ExportFaces;
  bleedMm: number | null;
};

export type ExportObjectsRule = {
  kind: 'objects';
  fileName: string;
  format: 'png' | 'jpeg';
  quality: number;
  dpi: number;
};

export type ExportPdfRule = {
  kind: 'pdf';
  fileName: string;
  dpi: number;
  faces: ExportFaces;
  useAmount: boolean;
  paper: ExportPaper;
};

export type ExportRule = ExportImagesRule | ExportObjectsRule | ExportPdfRule;

export const EXPORT_WATERMARK_DENSITIES = ['sparse', 'normal', 'dense'] as const;
export type ExportWatermarkDensity = (typeof EXPORT_WATERMARK_DENSITIES)[number];

export type ExportWatermark = {
  enabled: boolean;
  text: string;
  angle: number;
  density: ExportWatermarkDensity;
  opacity: number;
  size: number;
  color: string;
};

export type ExportProfile = {
  id: string;
  name: string;
  documents: string[];
  selection: ExportSelection;
  rule: ExportRule;
  output: {
    directory: string;
    conflict: 'replace' | 'skip';
    openFolder: boolean;
  };
  errorPolicy: 'continue' | 'stop';
  watermark: ExportWatermark;
  advanced: boolean;
};

export const DEFAULT_EXPORT_OUTPUT_DIRECTORY = 'exports';
export const OBJECTS_EXPORT_OUTPUT_DIRECTORY = 'objects';
export const ALL_DOCUMENTS_PATTERN = '**/*.ocdocument';
export const PDF_EXPORT_DPI = 300;

export const DPI_PRESETS = { draft: 150, standard: 300, print: 600 } as const;
export type ExportDpiPreset = keyof typeof DPI_PRESETS;

export const EXPORT_VARIABLE_KEYS = [
  'project:name', 'project:version', 'project:author', 'profile:name', 'date', 'time',
] as const;
export const EXPORT_PAGE_VARIABLE_KEYS = ['page', 'pages'] as const;
export const EXPORT_FILE_VARIABLE_KEYS = [
  'document:file', 'document:name', 'card:name', 'card:amount', 'face:key',
] as const;
export const EXPORT_OBJECT_VARIABLE_KEYS = [
  ...EXPORT_FILE_VARIABLE_KEYS.filter(key => key !== 'face:key'),
  ...EXPORT_VARIABLE_KEYS,
] as const;

export const EXPORT_VARIABLE_LABELS: Record<string, string> = {
  'project:name': 'Project name',
  'project:version': 'Project version',
  'project:author': 'Project author',
  'profile:name': 'Profile name',
  date: 'Export date',
  time: 'Export time',
  page: 'Page number',
  pages: 'Page count',
  'document:file': 'Document file name',
  'document:name': 'Document name',
  'card:name': 'Card name',
  'card:amount': 'Card amount',
  'face:key': 'Face (front / back)',
};

const DEFAULT_FILE_NAMES: Record<ExportRuleKind, string> = {
  images: '{{document:file}}_{{card:name}}_{{face:key}}',
  objects: '{{document:file}}_{{card:name}}',
  pdf: 'cards',
};

export function defaultExportDirectory(kind: ExportRuleKind): string {
  return kind === 'objects' ? OBJECTS_EXPORT_OUTPUT_DIRECTORY : DEFAULT_EXPORT_OUTPUT_DIRECTORY;
}

export function createExportWatermark(): ExportWatermark {
  return {
    enabled: false, text: '', angle: -30, density: 'normal',
    opacity: 0.15, size: 6, color: '#808080',
  };
}

export function createExportPaper(): ExportPaper {
  return {
    size: 'a4', width: 210, height: 297,
    orientation: 'portrait', orientationMode: 'auto',
    marginTop: 10, marginRight: 10, marginBottom: 10, marginLeft: 10,
    gapX: 0, gapY: 0, columns: 0, rows: 0,
    placement: 'center', cropMarks: true, duplex: 'none', regions: {},
  };
}

export function createExportRule(
  kind: ExportRuleKind,
  fileName = DEFAULT_FILE_NAMES[kind],
): ExportRule {
  if (kind === 'pdf') {
    return {
      kind, fileName, dpi: PDF_EXPORT_DPI, faces: 'front',
      useAmount: true, paper: createExportPaper(),
    };
  }
  if (kind === 'objects') {
    return { kind, fileName, format: 'png', quality: 0.92, dpi: 300 };
  }
  return { kind, fileName, format: 'png', quality: 0.92, dpi: 300, faces: 'both', bleedMm: null };
}

export function createExportProfile(name: string, id: string): ExportProfile {
  return {
    id,
    name,
    documents: [ALL_DOCUMENTS_PATTERN],
    selection: 'blueprint-and-instances',
    rule: createExportRule('images'),
    output: { directory: DEFAULT_EXPORT_OUTPUT_DIRECTORY, conflict: 'replace', openFolder: true },
    errorPolicy: 'continue',
    watermark: createExportWatermark(),
    advanced: false,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function option<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return (options as readonly string[]).includes(value as string) ? value as T : fallback;
}

function length(value: unknown, fallback: number, min = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min ? value : fallback;
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function parseWatermark(value: unknown): ExportWatermark {
  const source = isRecord(value) ? value : {};
  const fallback = createExportWatermark();
  return {
    enabled: source.enabled === true,
    text: text(source.text, fallback.text),
    angle: typeof source.angle === 'number' && Number.isFinite(source.angle)
      ? source.angle : fallback.angle,
    density: option(source.density, EXPORT_WATERMARK_DENSITIES, fallback.density),
    opacity: Math.min(1, length(source.opacity, fallback.opacity)),
    size: Math.max(1, length(source.size, fallback.size, 1)),
    color: text(source.color, fallback.color),
  };
}

function parseRegions(value: unknown): ExportPaper['regions'] {
  const source = isRecord(value) ? value : {};
  const regions: ExportPaper['regions'] = {};
  for (const region of EXPORT_PAGE_REGIONS) {
    const item = source[region];
    if (!isRecord(item)) continue;
    const fallback = createExportRegion(region);
    regions[region] = {
      content: text(item.content, ''),
      textAlign: option(item.textAlign, ['start', 'center', 'end', 'justify'], fallback.textAlign),
      verticalAlign: option(item.verticalAlign, ['top', 'center', 'bottom'], fallback.verticalAlign),
    };
  }
  return regions;
}

const PAPER_SIZE_KEYS = [...Object.keys(EXPORT_PAPER_SIZES), 'custom'] as ExportPaperSize[];

function parsePaper(value: unknown): ExportPaper {
  const source = isRecord(value) ? value : {};
  const fallback = createExportPaper();
  const size = option(source.size, PAPER_SIZE_KEYS, fallback.size);
  const stored = EXPORT_PAPER_SIZES[size === 'custom' ? 'a4' : size];
  return {
    size,
    width: length(source.width, stored[0], 1),
    height: length(source.height, stored[1], 1),
    orientation: option(source.orientation, ['portrait', 'landscape'], fallback.orientation),
    orientationMode: option(
      source.orientationMode, ['auto', 'manual'],
      typeof source.orientation === 'string' ? 'manual' : 'auto',
    ),
    marginTop: length(source.marginTop, fallback.marginTop),
    marginRight: length(source.marginRight, fallback.marginRight),
    marginBottom: length(source.marginBottom, fallback.marginBottom),
    marginLeft: length(source.marginLeft, fallback.marginLeft),
    gapX: length(source.gapX, fallback.gapX),
    gapY: length(source.gapY, fallback.gapY),
    columns: Math.floor(length(source.columns, fallback.columns)),
    rows: Math.floor(length(source.rows, fallback.rows)),
    placement: option(source.placement, ['center', 'top-left', 'distribute'], fallback.placement),
    cropMarks: typeof source.cropMarks === 'boolean' ? source.cropMarks : fallback.cropMarks,
    duplex: option(source.duplex, ['none', 'long-edge', 'short-edge'], fallback.duplex),
    regions: parseRegions(source.regions),
  };
}

function parseRule(value: unknown): ExportRule {
  const source = isRecord(value) ? value : {};
  const dpi = Math.max(72, length(source.dpi, 300, 72));
  const faces = option<ExportFaces>(
    source.faces, ['front', 'back', 'both'], source.kind === 'pdf' ? 'front' : 'both',
  );
  if (source.kind === 'pdf') {
    return {
      kind: 'pdf',
      fileName: text(source.fileName, DEFAULT_FILE_NAMES.pdf),
      dpi: PDF_EXPORT_DPI, faces,
      useAmount: typeof source.useAmount === 'boolean' ? source.useAmount : true,
      paper: parsePaper(source.paper),
    };
  }
  const kind = option(source.kind, ['images', 'objects'] as const, 'images');
  const format = option(source.format, ['png', 'jpeg'] as const, 'png');
  const quality = Math.min(1, Math.max(0.1, length(source.quality, 0.92, 0.1)));
  const fileName = text(source.fileName, DEFAULT_FILE_NAMES[kind]);
  if (kind === 'objects') return { kind, fileName, format, quality, dpi };
  const bleedMm = typeof source.bleedMm === 'number' && Number.isFinite(source.bleedMm)
    && source.bleedMm >= 0 ? source.bleedMm : null;
  return { kind, fileName, format, quality, dpi, faces, bleedMm };
}

export function parseExportProfile(value: unknown, id: string): ExportProfile {
  const source = isRecord(value) ? value : {};
  const output = isRecord(source.output) ? source.output : {};
  return {
    id,
    name: text(source.name, id),
    documents: Array.isArray(source.documents)
      ? [...new Set(source.documents.filter(
        (item): item is string => typeof item === 'string' && item.trim() !== '',
      ))]
      : [],
    selection: option(
      source.selection,
      ['instances', 'blueprint', 'blueprint-and-instances'],
      'blueprint-and-instances',
    ),
    rule: parseRule(source.rule),
    output: {
      directory: text(output.directory, ''),
      conflict: option(output.conflict, ['replace', 'skip'], 'replace'),
      openFolder: output.openFolder !== false,
    },
    errorPolicy: option(source.errorPolicy, ['continue', 'stop'], 'continue'),
    watermark: parseWatermark(source.watermark),
    advanced: source.advanced === true,
  };
}

export function parseExportProfiles(
  value: unknown,
  fallbackIds: readonly string[] = [],
): ExportProfile[] {
  if (!Array.isArray(value)) return [];
  return value.map((item, index) => parseExportProfile(
    item,
    (isRecord(item) && typeof item.id === 'string' && item.id !== '')
      ? item.id : (fallbackIds[index] ?? ''),
  ));
}

// Native writes this exact text (pretty JSON + one trailing LF) to
// .opencard/exports/<id>.json; the id lives in the file name only.
export function serializeExportProfile(profile: ExportProfile): string {
  const { id: _id, ...rest } = profile;
  const body: Record<string, unknown> = { ...rest };
  if (profile.rule.kind === 'objects') body.rule = { ...profile.rule, faces: 'both' };
  if (profile.rule.kind === 'pdf') body.rule = { ...profile.rule, dpi: PDF_EXPORT_DPI };
  if (profile.rule.kind === 'images') {
    const rule: Record<string, unknown> = { ...profile.rule };
    if (rule.bleedMm === null) delete rule.bleedMm;
    body.rule = rule;
  }
  return JSON.stringify(body, null, 2) + '\n';
}
