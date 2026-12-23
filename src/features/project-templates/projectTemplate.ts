import { t } from '../../foundation/i18n';

export const PROJECT_TEMPLATE_SCHEMA_VERSION = 1 as const;
export const PROJECT_TEMPLATE_PACKAGE_EXTENSION = 'octemplate';
export const PROJECT_TEMPLATE_PACKAGE_SUFFIX = '.' + PROJECT_TEMPLATE_PACKAGE_EXTENSION;
export const PROJECT_TEMPLATE_NAME_MAX_LENGTH = 80;
export const PROJECT_TEMPLATE_DESCRIPTION_MAX_LENGTH = 200;

export type ProjectTemplateSource = 'builtin' | 'user';
/** Template key: 'builtin:<id>' or 'user:<id>'. */
export type ProjectTemplateKey = string;

export type ProjectTemplateLocalizedText = Readonly<Record<string, string>>;

export interface ProjectTemplateLocalization {
  name?: ProjectTemplateLocalizedText;
  description?: ProjectTemplateLocalizedText;
}

export interface ProjectTemplateManifest {
  schemaVersion: typeof PROJECT_TEMPLATE_SCHEMA_VERSION;
  id: string;
  name: string;
  description: string;
  entry?: string;
  entries?: readonly string[];
  covers?: readonly string[];
  i18n?: ProjectTemplateLocalization;
}

export interface ProjectTemplate extends ProjectTemplateManifest {
  key: ProjectTemplateKey;
  source: ProjectTemplateSource;
  rootPath: string;
  contentPath: string;
  coverPaths: readonly string[];
  entryNames?: Readonly<Record<string, string>>;
}

export interface TemplateCatalogWarning {
  path: string;
  reason: string;
}

export interface TemplateCatalogSnapshot {
  templates: ProjectTemplate[];
  warnings: TemplateCatalogWarning[];
}

export interface TemplateProjectInspection {
  sourcePath: string;
  suggestedName: string;
  entries: string[];
  entryNames: Record<string, string>;
  coverCandidates: string[];
}

export interface CreateUserTemplateRequest {
  sourcePath: string;
  name: string;
  description: string;
  entry: string;
  entries?: string[];
  covers: string[];
}

export interface ExportProjectTemplateRequest extends CreateUserTemplateRequest {
  outputPath: string;
  excludedPaths: string[];
}

export interface CreateProjectFromTemplateRequest {
  template: ProjectTemplate;
  parentPath: string;
  projectName: string;
  resourcePackageKeys?: readonly string[];
}

export interface CreatedProject {
  path: string;
  entry?: string;
}

export type TemplateServiceErrorCode =
  | 'invalid-catalog'
  | 'invalid-manifest'
  | 'invalid-project-name'
  | 'invalid-template-name'
  | 'description-too-long'
  | 'source-not-project'
  | 'source-not-template'
  | 'source-has-symlink'
  | 'entry-not-found'
  | 'cover-not-found'
  | 'parent-not-found'
  | 'target-exists'
  | 'template-exists'
  | 'builtin-delete-forbidden'
  | 'copy-failed'
  | 'invalid-package'
  | 'archive-failed';

export class TemplateServiceError extends Error {
  readonly cause?: unknown;
  constructor(
    readonly code: TemplateServiceErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message);
    this.name = 'TemplateServiceError';
    this.cause = options?.cause;
  }
}

const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const INVALID_PROJECT_NAME_CHARACTERS = /[<>:\"/\\|?*\u0000-\u001f]/;
const SAFE_TEMPLATE_ID = /^[a-z0-9][a-z0-9-]*$/;
const COVER_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'svg']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSafeTemplateRelativePath(value: string): boolean {
  const normalized = value.replace(/\\/g, '/').trim();
  return normalized.length > 0
    && !normalized.startsWith('/')
    && !/^[a-z]:/i.test(normalized)
    && !normalized.split('/').some(seg => seg === '' || seg === '.' || seg === '..');
}

export function isProjectCoverPath(value: string): boolean {
  if (!isSafeTemplateRelativePath(value)) return false;
  const normalized = value.replace(/\\/g, '/').trim();
  const base = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return false;
  return COVER_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
}

function parseLocalizedText(value: unknown): ProjectTemplateLocalizedText | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.some(([locale, text]) => !locale || typeof text !== 'string' || !text.trim())) return null;
  return Object.fromEntries(entries.map(([locale, text]) => [locale, (text as string).trim()]));
}

function parseLocalization(value: unknown): ProjectTemplateLocalization | null {
  if (!isRecord(value)) return null;
  const name = value.name === undefined ? undefined : parseLocalizedText(value.name);
  const description = value.description === undefined ? undefined : parseLocalizedText(value.description);
  if (value.name !== undefined && !name) return null;
  if (value.description !== undefined && !description) return null;
  return {
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
  };
}

function normalizePathValue(value: string): string {
  return value.replace(/\\/g, '/').trim();
}

export function parseProjectTemplateManifest(value: unknown): ProjectTemplateManifest | null {
  if (!isRecord(value) || value.schemaVersion !== PROJECT_TEMPLATE_SCHEMA_VERSION) return null;
  if (typeof value.id !== 'string' || !SAFE_TEMPLATE_ID.test(value.id)) return null;
  if (typeof value.name !== 'string' || validateTemplateName(value.name) !== null) return null;
  if (typeof value.description !== 'string'
    || value.description.length > PROJECT_TEMPLATE_DESCRIPTION_MAX_LENGTH) return null;
  if (value.entry !== undefined
    && (typeof value.entry !== 'string' || !isSafeTemplateRelativePath(value.entry))) return null;
  if (value.entries !== undefined && (
    !Array.isArray(value.entries)
    || value.entries.length === 0
    || !value.entries.every(e => typeof e === 'string' && isSafeTemplateRelativePath(e))
  )) return null;
  if (value.covers !== undefined && (
    !Array.isArray(value.covers)
    || !value.covers.every(c => typeof c === 'string' && isProjectCoverPath(c))
  )) return null;
  const i18n = value.i18n === undefined ? undefined : parseLocalization(value.i18n);
  if (value.i18n !== undefined && !i18n) return null;
  const covers = Array.isArray(value.covers)
    ? [...new Set(value.covers.map(c => normalizePathValue(c as string)))]
    : [];
  const entry = typeof value.entry === 'string' ? normalizePathValue(value.entry) : undefined;
  const entries = Array.isArray(value.entries)
    ? [...new Set(value.entries.map(c => normalizePathValue(c as string)))]
    : [];
  if (entries.length > 0 && (!entry || !entries.includes(entry))) return null;
  return {
    schemaVersion: PROJECT_TEMPLATE_SCHEMA_VERSION,
    id: value.id,
    name: value.name.trim(),
    description: value.description.trim(),
    ...(entry ? { entry } : {}),
    ...(entries.length > 0 ? { entries } : {}),
    ...(covers.length > 0 ? { covers } : {}),
    ...(i18n && Object.keys(i18n).length > 0 ? { i18n } : {}),
  };
}

export function resolveTemplateEntries(
  template: Pick<ProjectTemplateManifest, 'entry' | 'entries'>,
): string[] {
  return [...new Set([template.entry, ...(template.entries ?? [])]
    .filter((e): e is string => Boolean(e)))];
}

function resolveProjectTemplateText(
  localized: ProjectTemplateLocalizedText | undefined,
  fallback: string,
  locale: string,
): string {
  const candidates = [
    locale,
    locale.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US',
    'en-US',
  ];
  for (const candidate of candidates) {
    const value = localized?.[candidate];
    if (value) return value;
  }
  return Object.values(localized ?? {})[0] ?? fallback;
}

export function resolveProjectTemplateName(template: ProjectTemplate, locale: string): string {
  return resolveProjectTemplateText(template.i18n?.name, template.name, locale);
}

export function resolveProjectTemplateDescription(template: ProjectTemplate, locale: string): string {
  return resolveProjectTemplateText(template.i18n?.description, template.description, locale);
}

export function validateProjectName(value: string): TemplateServiceErrorCode | null {
  if (/[. ]$/.test(value)) return 'invalid-project-name';
  if (INVALID_PROJECT_NAME_CHARACTERS.test(value)) return 'invalid-project-name';
  const name = value.trim();
  if (!name || name.length > PROJECT_TEMPLATE_NAME_MAX_LENGTH) return 'invalid-project-name';
  if (name === '.' || name === '..') return 'invalid-project-name';
  if (WINDOWS_RESERVED_NAMES.test(name)) return 'invalid-project-name';
  return null;
}

export function validateTemplateName(value: string): TemplateServiceErrorCode | null {
  const name = value.trim();
  return !name || name.length > PROJECT_TEMPLATE_NAME_MAX_LENGTH
    ? 'invalid-template-name'
    : null;
}

export function validateTemplateDescription(value: string): TemplateServiceErrorCode | null {
  return value.trim().length > PROJECT_TEMPLATE_DESCRIPTION_MAX_LENGTH
    ? 'description-too-long'
    : null;
}

const ERROR_KEY_BY_CODE: Record<TemplateServiceErrorCode, string> = {
  'invalid-catalog': 'invalidCatalog',
  'invalid-manifest': 'invalidManifest',
  'invalid-project-name': 'invalidProjectName',
  'invalid-template-name': 'invalidTemplateName',
  'description-too-long': 'descriptionTooLong',
  'source-not-project': 'sourceNotProject',
  'source-not-template': 'sourceNotTemplate',
  'source-has-symlink': 'sourceHasSymlink',
  'entry-not-found': 'entryNotFound',
  'cover-not-found': 'coverNotFound',
  'template-exists': 'templateExists',
  'parent-not-found': 'parentNotFound',
  'target-exists': 'targetExists',
  'builtin-delete-forbidden': 'builtinDeleteForbidden',
  'copy-failed': 'copyFailed',
  'invalid-package': 'invalidPackage',
  'archive-failed': 'archiveFailed',
};

export function templateErrorLocaleKey(code: TemplateServiceErrorCode): string {
  return 'projectTemplates.errors.' + ERROR_KEY_BY_CODE[code];
}

export function resolveTemplateErrorMessage(cause: unknown): string {
  if (!(cause instanceof TemplateServiceError)) return t('projectTemplates.errors.unknown');
  return t(templateErrorLocaleKey(cause.code));
}

export function describeTemplateFailure(cause: unknown): string {
  if (cause instanceof TemplateServiceError) return cause.code + ': ' + cause.message;
  return cause instanceof Error ? cause.message : String(cause);
}
