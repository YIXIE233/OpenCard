import {
  PROJECT_TEMPLATE_SCHEMA_VERSION,
  resolveProjectTemplateName,
} from './projectTemplate';
import type { ProjectTemplate, TemplateServiceErrorCode } from './projectTemplate';

export const STANDARD_TEMPLATE_ID = 'standard';
export const TUTORIAL_TEMPLATE_ID = 'tutorial';
export const STANDARD_TEMPLATE_KEY = 'builtin:' + STANDARD_TEMPLATE_ID;
export const TUTORIAL_TEMPLATE_KEY = 'builtin:' + TUTORIAL_TEMPLATE_ID;

function builtinTemplate(
  id: string,
  name: string,
  description: string,
  entry: string | undefined,
  zhName: string,
  zhDescription: string,
): ProjectTemplate {
  return {
    schemaVersion: PROJECT_TEMPLATE_SCHEMA_VERSION,
    id,
    name,
    description,
    ...(entry ? { entry, entries: [entry] } : {}),
    i18n: {
      name: { 'en-US': name, 'zh-CN': zhName },
      description: { 'en-US': description, 'zh-CN': zhDescription },
    },
    key: 'builtin:' + id,
    source: 'builtin',
    rootPath: '',
    contentPath: '',
    coverPaths: [],
  };
}

/** Built-in templates shipped with OpenCard (descriptors; host resolves files). */
export const BUILTIN_TEMPLATES: readonly ProjectTemplate[] = [
  builtinTemplate(
    STANDARD_TEMPLATE_ID,
    'Standard Project',
    'Start with the standard OpenCard project structure and an empty card.',
    'Card 1.ocdocument',
    '\u6807\u51c6\u9879\u76ee',
    '\u4ece\u6807\u51c6\u9879\u76ee\u7ed3\u6784\u548c\u4e00\u5f20\u7a7a\u767d\u5361\u724c\u5f00\u59cb\u3002',
  ),
  builtinTemplate(
    TUTORIAL_TEMPLATE_ID,
    'Tutorial Project',
    'Includes a sample deck of four-color number cards. Open it to learn about masters and cards.',
    undefined,
    '\u65b0\u624b\u6559\u7a0b',
    '\u5305\u542b\u4e00\u526f\u56db\u8272\u6570\u5b57\u724c\u793a\u4f8b\uff0c'
      + '\u6253\u5f00\u540e\u5f15\u5bfc\u4f60\u4e86\u89e3\u6bcd\u7248\u4e0e\u5361\u724c\u3002',
  ),
];

export function isBuiltinTemplateKey(key: string | null | undefined): boolean {
  return !!key && key.startsWith('builtin:');
}

export function isTutorialTemplateKey(key: string | null | undefined): boolean {
  return key === TUTORIAL_TEMPLATE_KEY;
}

export function builtinTemplates(): ProjectTemplate[] {
  return [...BUILTIN_TEMPLATES];
}

export interface TemplateGroups {
  builtin: ProjectTemplate[];
  user: ProjectTemplate[];
}

/** Splits a catalog into sections; user templates sort by localized name. */
export function groupTemplates(
  templates: readonly ProjectTemplate[],
  locale: string,
): TemplateGroups {
  const builtin = templates.filter(template => template.source === 'builtin');
  const user = templates.filter(template => template.source === 'user');
  user.sort((a, b) => resolveProjectTemplateName(a, locale)
    .localeCompare(resolveProjectTemplateName(b, locale)));
  return { builtin, user };
}

export function findTemplate(
  templates: readonly ProjectTemplate[],
  key: string | null | undefined,
): ProjectTemplate | null {
  if (!key) return null;
  return templates.find(template => template.key === key) ?? null;
}

/** Default selection: the first template (standard) when nothing is chosen. */
export function defaultTemplateKey(templates: readonly ProjectTemplate[]): string | null {
  return templates[0]?.key ?? null;
}

export function templateGroupLabelKey(source: ProjectTemplate['source']): string {
  return source === 'builtin'
    ? 'projectTemplates.sections.builtinTemplates'
    : 'projectTemplates.sections.userTemplates';
}

export function targetPreview(parentPath: string, projectName: string): string {
  if (!parentPath || !projectName.trim()) return '';
  const separator = parentPath.includes('\\') ? '\\' : '/';
  const parent = parentPath.replace(/[\\/]+$/, '');
  return parent
    ? parent + separator + projectName.trim()
    : separator + projectName.trim();
}

export type TemplateExportErrorCode = TemplateServiceErrorCode;

/** ---- Export selection (pure toggles over an inspection result) ---- */

export interface ExportSelectionState {
  entries: string[];
  covers: string[];
  excludedPaths: string[];
}

export const PROTECTED_EXPORT_PATHS: readonly string[] = [
  'project.json',
  'fonts.json',
  'locale.json',
];
export const RUNTIME_CACHE_PATH = '.opencard-cache';

export function normalizeExportRelativePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

export function exportPathContains(parent: string, child: string): boolean {
  return child === parent || child.startsWith(parent + '/');
}

export function isExportPathExcluded(state: ExportSelectionState, path: string): boolean {
  const normalized = normalizeExportRelativePath(path);
  return normalized === RUNTIME_CACHE_PATH
    || normalized.startsWith(RUNTIME_CACHE_PATH + '/')
    || state.excludedPaths.some(excluded => exportPathContains(excluded, normalized));
}

export function isProtectedExportPath(path: string): boolean {
  return PROTECTED_EXPORT_PATHS.includes(normalizeExportRelativePath(path));
}

export function toggleExportPathIncluded(state: ExportSelectionState, path: string): ExportSelectionState {
  const normalized = normalizeExportRelativePath(path);
  if (!normalized || isProtectedExportPath(normalized) || normalized === RUNTIME_CACHE_PATH) return state;
  const covering = state.excludedPaths.find(e => exportPathContains(e, normalized));
  if (covering) {
    return { ...state, excludedPaths: state.excludedPaths.filter(e => e !== covering) };
  }
  return {
    entries: state.entries.filter(e => !exportPathContains(normalized, e)),
    covers: state.covers.filter(c => !exportPathContains(normalized, c)),
    excludedPaths: state.excludedPaths.filter(e => !exportPathContains(normalized, e))
      .concat(normalized),
  };
}

export function toggleExportEntry(
  state: ExportSelectionState,
  availableEntries: readonly string[],
  path: string,
): ExportSelectionState {
  const normalized = normalizeExportRelativePath(path);
  if (!availableEntries.includes(normalized) || isExportPathExcluded(state, normalized)) return state;
  return {
    ...state,
    entries: state.entries.includes(normalized)
      ? state.entries.filter(e => e !== normalized)
      : [...state.entries, normalized],
  };
}

export function toggleExportCover(
  state: ExportSelectionState,
  availableCovers: readonly string[],
  path: string,
): ExportSelectionState {
  const normalized = normalizeExportRelativePath(path);
  if (!availableCovers.includes(normalized) || isExportPathExcluded(state, normalized)) return state;
  return {
    ...state,
    covers: state.covers.includes(normalized)
      ? state.covers.filter(c => c !== normalized)
      : [...state.covers, normalized],
  };
}

export function safeTemplateFileName(value: string): string {
  return value.trim().replace(/[<>:\"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/g, '')
    || 'template';
}
