import type { ExportIntent, ExportPlanIssue, ExportPlanSummary } from './exportPorts';
import {
  createExportRegion,
  createExportRule,
  defaultExportDirectory,
  DPI_PRESETS,
  EXPORT_FILE_VARIABLE_KEYS,
  EXPORT_OBJECT_VARIABLE_KEYS,
  EXPORT_PAGE_VARIABLE_KEYS,
  EXPORT_PAPER_SIZES,
  EXPORT_VARIABLE_KEYS,
  PDF_EXPORT_DPI,
  type ExportDpiPreset,
  type ExportFaces,
  type ExportOrientation,
  type ExportPaper,
  type ExportPaperSize,
  type ExportProfile,
  type ExportRegion,
  type ExportRule,
  type ExportRuleKind,
} from './exportTypes';

export const VARIABLE_TOKEN_RE = /\{\{\s*([^{}]*?)\s*\}\}/g;

export function matchDpiPreset(dpi: number): ExportDpiPreset | 'custom' {
  const found = (Object.keys(DPI_PRESETS) as ExportDpiPreset[])
    .find(key => DPI_PRESETS[key] === dpi);
  return found ?? 'custom';
}

export function dpiPresetValue(key: string): number | null {
  return (DPI_PRESETS as Record<string, number>)[key] ?? null;
}

export function paperSizeLabel(size: ExportPaperSize): string {
  if (size === 'custom') return 'Custom';
  const dims = EXPORT_PAPER_SIZES[size];
  return size.toUpperCase() + ' (' + dims[0] + ' \u00d7 ' + dims[1] + ' mm)';
}

export function naturalOrientation(width: number, height: number): ExportOrientation {
  return width <= height ? 'portrait' : 'landscape';
}

export function resolveOrientation(paper: ExportPaper): ExportOrientation {
  return paper.orientationMode === 'auto'
    ? naturalOrientation(paper.width, paper.height) : paper.orientation;
}

export function withPaperSize(paper: ExportPaper, size: ExportPaperSize): ExportPaper {
  if (size === 'custom') return { ...paper, size };
  const dims = EXPORT_PAPER_SIZES[size];
  const next: ExportPaper = { ...paper, size, width: dims[0], height: dims[1] };
  if (next.orientationMode === 'auto') {
    next.orientation = naturalOrientation(next.width, next.height);
  }
  return next;
}

export function withOrientationMode(
  paper: ExportPaper,
  mode: 'auto' | 'portrait' | 'landscape',
): ExportPaper {
  if (mode === 'auto') {
    return {
      ...paper, orientationMode: 'auto',
      orientation: naturalOrientation(paper.width, paper.height),
    };
  }
  return { ...paper, orientationMode: 'manual', orientation: mode };
}

/** Switch rule kind keeping dpi/faces; objects lose faces (always both). */
export function applyRuleKind(profile: ExportProfile, kind: ExportRuleKind): ExportProfile {
  if (kind === profile.rule.kind) return profile;
  const created = createExportRule(kind, kind === 'pdf' ? profile.name : undefined);
  const rule: ExportRule = created.kind === 'pdf'
    ? { ...created, dpi: PDF_EXPORT_DPI, faces: profile.rule.kind === 'objects' ? 'front' : profile.rule.faces }
    : created.kind === 'objects'
      ? { ...created, dpi: profile.rule.dpi }
      : {
        ...created, dpi: profile.rule.dpi,
        faces: profile.rule.kind === 'pdf' ? profile.rule.faces : created.faces,
        bleedMm: profile.rule.kind === 'images' ? profile.rule.bleedMm : null,
      };
  const directory = profile.output.directory === defaultExportDirectory(profile.rule.kind)
    ? defaultExportDirectory(kind) : profile.output.directory;
  return { ...profile, rule, output: { ...profile.output, directory } };
}

export function withRegion(
  paper: ExportPaper,
  region: keyof ExportPaper['regions'] & string,
  patch: Partial<ExportRegion>,
): ExportPaper {
  const current = paper.regions[region] ?? createExportRegion(region);
  return { ...paper, regions: { ...paper.regions, [region]: { ...current, ...patch } } };
}

export function allowedVariablesFor(kind: ExportRuleKind): readonly string[] {
  if (kind === 'objects') return EXPORT_OBJECT_VARIABLE_KEYS;
  if (kind === 'pdf') return EXPORT_VARIABLE_KEYS;
  return [...EXPORT_FILE_VARIABLE_KEYS, ...EXPORT_VARIABLE_KEYS];
}

export function findUnknownExportVariable(
  template: string,
  allowed: readonly string[],
): string | null {
  const allowedSet = new Set(allowed);
  for (const match of template.matchAll(VARIABLE_TOKEN_RE)) {
    if (allowedSet.has('card:name') && /^(card|document):.+$/.test(match[1])) continue;
    if (!allowedSet.has(match[1])) return match[0];
  }
  return null;
}

export function validateExportDraft(profile: ExportProfile): ExportPlanIssue[] {
  const issues: ExportPlanIssue[] = [];
  const rule = profile.rule;
  if (profile.name.trim() === '') issues.push({ code: 'invalid-profile-name' });
  if (profile.documents.filter(path => path.trim() !== '').length === 0) {
    issues.push({ code: 'documents-required' });
  }
  if (profile.output.directory.trim() === '') issues.push({ code: 'output-required' });
  if (rule.fileName.trim() === '') issues.push({ code: 'invalid-file-name' });
  if (!Number.isFinite(rule.dpi) || rule.dpi < 72) issues.push({ code: 'invalid-scale' });
  const outputToken = findUnknownExportVariable(profile.output.directory, EXPORT_VARIABLE_KEYS);
  if (outputToken) issues.push({ code: 'unknown-variable', path: outputToken });
  if (rule.kind === 'images' && rule.bleedMm !== null && rule.bleedMm < 0) {
    issues.push({ code: 'invalid-scale', path: 'bleedMm' });
  }
  const token = findUnknownExportVariable(rule.fileName, allowedVariablesFor(rule.kind));
  if (token) issues.push({ code: 'unknown-variable', path: token });
  if (rule.kind === 'pdf') {
    const paper = rule.paper;
    if (paper.width < 1 || paper.height < 1 || paper.marginLeft + paper.marginRight >= paper.width
      || paper.marginTop + paper.marginBottom >= paper.height) {
      issues.push({ code: 'paper-too-small' });
    }
    if ([paper.columns, paper.rows].some(count => !Number.isInteger(count) || count < 0)) issues.push({ code: 'invalid-grid' });
    for (const region of Object.values(paper.regions)) {
      if (!region) continue;
      const bad = findUnknownExportVariable(
        region.content, [...EXPORT_VARIABLE_KEYS, ...EXPORT_PAGE_VARIABLE_KEYS],
      );
      if (bad) issues.push({ code: 'unknown-variable', path: bad });
    }
  }
  if (profile.watermark.enabled) {
    const bad = findUnknownExportVariable(
      profile.watermark.text, EXPORT_VARIABLE_KEYS,
    );
    if (bad) issues.push({ code: 'unknown-variable', path: bad });
  }
  return issues;
}

function globToRegExp(pattern: string): RegExp {
  let source = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        source += pattern[i + 2] === '/' ? '(?:.*/)?' : '.*';
        i += 1;
        if (pattern[i + 1] === '/') i += 1;
      } else {
        source += '[^/]*';
      }
    } else if ('\\^$+?.()|{}[]'.includes(ch)) {
      source += '\\' + ch;
    } else {
      source += ch;
    }
  }
  return new RegExp('^' + source + '$');
}

export function matchExportDocuments(
  patterns: readonly string[],
  documents: readonly string[],
): string[] {
  const regexes = patterns.map(pattern => globToRegExp(pattern.replace(/\\/g, '/')));
  return documents.filter(path => regexes.some(re => re.test(path.replace(/\\/g, '/'))));
}

export function facesOf(faces: ExportFaces): readonly string[] {
  if (faces === 'front') return ['front'];
  if (faces === 'back') return ['back'];
  return ['front', 'back'];
}

/** Without the native planner we know document matches, not instance or file counts. */
export function localPlanSummary(
  profile: ExportProfile,
  documents: readonly string[],
): ExportPlanSummary {
  const matched = matchExportDocuments(profile.documents, documents);
  const rule = profile.rule;
  const issues = validateExportDraft(profile);
  return {
    documentCount: matched.length,
    cardCount: 0,
    fileCount: 0,
    pageCount: 0,
    unavailable: true,
    dpi: rule.kind === 'pdf' ? PDF_EXPORT_DPI : rule.dpi,
    outputPath: profile.output.directory,
    samplePaths: [],
    issues,
  };
}

export function resolvePaper(paper: ExportPaper): ExportPaper {
  return { ...paper, orientation: resolveOrientation(paper) };
}

export function toExportIntent(profile: ExportProfile): ExportIntent {
  const base = {
    profileId: profile.id,
    profileName: profile.name,
    documents: [...profile.documents],
    selection: profile.selection,
    output: { ...profile.output },
    errorPolicy: profile.errorPolicy,
    watermark: { ...profile.watermark },
  };
  const rule = profile.rule;
  if (rule.kind === 'pdf') {
    return {
      ...base, kind: 'pdf', fileName: rule.fileName, dpi: PDF_EXPORT_DPI,
      faces: rule.faces, useAmount: rule.useAmount, paper: resolvePaper(rule.paper),
    };
  }
  if (rule.kind === 'objects') {
    return {
      ...base, kind: 'objects', fileName: rule.fileName, format: rule.format,
      quality: rule.quality, dpi: rule.dpi, faces: 'both', bleedOverrideMm: 0,
    };
  }
  return {
    ...base, kind: 'images', fileName: rule.fileName, format: rule.format,
    quality: rule.quality, dpi: rule.dpi, faces: rule.faces, bleedMm: rule.bleedMm,
  };
}
