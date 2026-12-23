/**
 * Editor-type resolver: port of features/workspace/model/fileTypes.ts.
 * Resolution order is the baseline order: patterns first, then exact file
 * names, then extensions, first match wins. Every baseline extension maps
 * to its exact baseline editorId; unmatched paths are 'unsupported-file'.
 * The .octemplate row is added for the external-open router: the baseline
 * has no editor for it (it imports a template instead of opening one).
 */
import type { IconTone } from '../../components/base/OcIcon';
import {
  getPathBasename, getPathExtension, globMatches, isWindowsLikePath,
  normalizeWorkspacePath,
} from './workspacePaths';

export type WorkspaceEditorId =
  | 'monaco' | 'project-config' | 'gitignore' | 'font-registry' | 'icon-registry'
  | 'custom-block-registry' | 'dictionary' | 'package-manifest' | 'package-manager'
  | 'card-designer' | 'ocstate-editor' | 'font-preview' | 'image-preview'
  | 'pdf-preview' | 'unsupported-file';

export interface WorkspaceFileTypeDefinition {
  id: string;
  labelKey: string;
  extensions?: readonly string[];
  patterns?: readonly string[];
  fileNames?: readonly string[];
  icon: string;
  iconTone?: IconTone;
  language?: string;
  editorId: WorkspaceEditorId;
  previewable?: boolean;
  folder?: true;
  diff?: 'resource' | 'document';
}

export interface WorkspaceEditorResolution {
  path: string;
  fileTypeId: string;
  labelKey: string;
  editorId: WorkspaceEditorId;
  icon: string;
  iconTone?: IconTone;
  language?: string;
  previewable: boolean;
  folder: boolean;
  diff?: 'resource' | 'document';
  extension: string;
}

const tone = {
  opencard: 'file-opencard',
  json: 'file-json',
  markdown: 'file-markdown',
  typescript: 'file-typescript',
  javascript: 'file-javascript',
  vue: 'file-vue',
  html: 'file-html',
  css: 'file-css',
  image: 'file-image',
  config: 'file-config',
} as const satisfies Record<string, IconTone>;

export const unsupportedFileType: WorkspaceFileTypeDefinition = {
  id: 'unsupported',
  labelKey: 'fileTypes.unsupported',
  icon: 'mdiFileOutline',
  iconTone: 'muted',
  editorId: 'unsupported-file',
};

export const workspaceFileTypes: readonly WorkspaceFileTypeDefinition[] = [
  {
    id: 'plaintext', labelKey: 'fileTypes.plaintext', extensions: ['txt'],
    icon: 'mdiCardTextOutline', iconTone: 'muted', language: 'plaintext', editorId: 'monaco',
  },
  {
    id: 'opencard-project-profile', labelKey: 'fileTypes.opencardProjectProfile',
    patterns: ['.opencard/project.json'], icon: 'mdiFileCogOutline', iconTone: tone.config,
    language: 'json', editorId: 'project-config', previewable: true,
  },
  {
    id: 'gitignore', labelKey: 'fileTypes.gitignore', fileNames: ['.gitignore'],
    icon: 'mdiEyeOffOutline', iconTone: tone.config, language: 'plaintext', editorId: 'gitignore',
  },
  {
    id: 'opencard-font-registry', labelKey: 'fileTypes.opencardFontRegistry',
    patterns: ['.opencard/fonts/fonts.json', '.opencard/fonts.json'], icon: 'mdiFormatFont', iconTone: tone.config,
    language: 'json', editorId: 'font-registry', previewable: true,
  },
  {
    id: 'opencard-icon-registry', labelKey: 'fileTypes.opencardIconRegistry',
    patterns: ['.opencard/icons'], folder: true, icon: 'mdiStickerEmoji', iconTone: tone.config,
    language: 'json', editorId: 'icon-registry', previewable: true,
  },
  {
    id: 'opencard-icon-set', labelKey: 'fileTypes.opencardIconRegistry',
    patterns: ['.opencard/icons/*/icon-set.json'], icon: 'mdiStickerEmoji', iconTone: tone.config,
    language: 'json', editorId: 'icon-registry', previewable: true,
  },
  {
    id: 'opencard-custom-block-registry', labelKey: 'fileTypes.opencardCustomBlockRegistry',
    patterns: ['.opencard/blocks/blocks.json'], icon: 'mdiToyBrickOutline', iconTone: tone.config,
    language: 'json', editorId: 'custom-block-registry', previewable: true,
  },
  {
    id: 'opencard-dictionary', labelKey: 'fileTypes.opencardDictionary',
    patterns: ['.opencard/locale.json'], icon: 'mdiTranslate', iconTone: tone.config,
    language: 'json', editorId: 'dictionary', previewable: true,
  },
  {
    id: 'opencard-resource-package', labelKey: 'fileTypes.opencardResourcePackage',
    extensions: ['ocpack'], patterns: ['.opencard/manifest.json'], icon: 'mdiPackageVariantClosed', iconTone: tone.opencard,
    editorId: 'package-manifest', previewable: true,
  },
  {
    id: 'opencard-package-directory', labelKey: 'fileTypes.opencardResourcePackage',
    patterns: ['.opencard/packages'], folder: true, icon: 'mdiPackageVariantClosed',
    iconTone: tone.config, editorId: 'package-manager', previewable: true,
  },
  {
    id: 'opencard', labelKey: 'fileTypes.opencard', extensions: ['ocdocument'],
    icon: 'mdiCardsOutline', iconTone: tone.opencard, language: 'json',
    editorId: 'card-designer', previewable: true, diff: 'document',
  },
  {
    id: 'ocstate', labelKey: 'fileTypes.ocstate', extensions: ['ocstate'],
    icon: 'mdiViewDashboard', iconTone: tone.opencard, language: 'json', editorId: 'ocstate-editor',
  },
  {
    id: 'opencard-custom-block', labelKey: 'fileTypes.opencardCustomBlock', extensions: ['ocblock'],
    icon: 'mdiToyBrickOutline', iconTone: 'block-simple-container', editorId: 'unsupported-file',
  },
  {
    id: 'opencard-template', labelKey: 'fileTypes.opencardTemplate', extensions: ['octemplate'],
    icon: 'mdiPackageVariantClosed', iconTone: tone.opencard, editorId: 'unsupported-file',
  },
  {
    id: 'json', labelKey: 'fileTypes.json', extensions: ['json'], patterns: ['**/package.json'],
    fileNames: ['package-lock.json', 'tsconfig.json', 'jsconfig.json'],
    icon: 'mdiCodeJson', iconTone: tone.json, language: 'json', editorId: 'monaco', previewable: true,
  },
  {
    id: 'markdown', labelKey: 'fileTypes.markdown', extensions: ['md'], fileNames: ['readme.md'],
    icon: 'mdiLanguageMarkdownOutline', iconTone: tone.markdown, language: 'markdown', editorId: 'monaco',
  },
  {
    id: 'typescript', labelKey: 'fileTypes.typescript', extensions: ['ts', 'tsx'],
    fileNames: ['vite.config.ts'], icon: 'mdiLanguageTypescript', iconTone: tone.typescript,
    language: 'typescript', editorId: 'monaco',
  },
  {
    id: 'javascript', labelKey: 'fileTypes.javascript', extensions: ['js', 'jsx', 'mjs', 'cjs'],
    icon: 'mdiLanguageJavascript', iconTone: tone.javascript, language: 'javascript', editorId: 'monaco',
  },
  {
    id: 'vue', labelKey: 'fileTypes.vue', extensions: ['vue'], icon: 'mdiVuejs',
    iconTone: tone.vue, language: 'vue', editorId: 'monaco',
  },
  {
    id: 'html', labelKey: 'fileTypes.html', extensions: ['html'], icon: 'mdiLanguageHtml5',
    iconTone: tone.html, language: 'html', editorId: 'monaco',
  },
  {
    id: 'css', labelKey: 'fileTypes.css', extensions: ['css', 'scss', 'sass', 'less'],
    icon: 'mdiLanguageCss3', iconTone: tone.css, language: 'css', editorId: 'monaco',
  },
  {
    id: 'font', labelKey: 'fileTypes.font', extensions: ['woff', 'woff2', 'ttf', 'otf', 'ttc', 'otc'],
    icon: 'mdiFormatFont', iconTone: 'active', editorId: 'font-preview', diff: 'resource',
  },
  {
    id: 'image', labelKey: 'fileTypes.image', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'],
    icon: 'mdiFileImageOutline', iconTone: tone.image, editorId: 'image-preview', diff: 'resource',
  },
  {
    id: 'pdf', labelKey: 'fileTypes.pdf', extensions: ['pdf'], icon: 'mdiFilePdfBox',
    iconTone: 'danger', editorId: 'pdf-preview',
  },
  {
    id: 'env', labelKey: 'fileTypes.env',
    fileNames: ['.env', '.env.local', '.env.development', '.env.production'],
    icon: 'mdiFileKeyOutline', iconTone: 'warning', language: 'plaintext', editorId: 'monaco',
  },
  {
    // Baseline quirk kept exact: this second '.gitignore' id is unreachable for
    // .gitignore itself (the first definition wins) but owns .gitattributes.
    id: 'gitignore', labelKey: 'fileTypes.git', fileNames: ['.gitignore', '.gitattributes'],
    icon: 'mdiSourceBranch', iconTone: 'danger', language: 'plaintext', editorId: 'monaco',
  },
];

function normalizeSegment(value: string): string {
  return value.trim().toLowerCase();
}

export function resolveWorkspaceFileType(
  path: string, projectRoot?: string,
): WorkspaceFileTypeDefinition {
  const baseName = normalizeSegment(getPathBasename(path));
  const rawBaseName = getPathBasename(path);
  const normalizedPath = normalizeWorkspacePath(path)
    .replace(/^.*\/(?=\.opencard\/)/i, '')
    .replace(/^\/+/, '');
  const caseInsensitive = isWindowsLikePath(projectRoot ?? path);
  const patternMatch = workspaceFileTypes.find(definition => definition.patterns?.some(pattern => (
    globMatches(normalizedPath, pattern, caseInsensitive)
  )));
  if (patternMatch) return patternMatch;
  const fileNameMatch = workspaceFileTypes.find(definition => Boolean(definition.fileNames?.some(fileName => (
    caseInsensitive ? normalizeSegment(fileName) === baseName : fileName === rawBaseName
  ))));
  if (fileNameMatch) return fileNameMatch;
  const extension = getPathExtension(path);
  const extensionMatch = workspaceFileTypes.find(definition =>
    definition.extensions?.some(candidate => normalizeSegment(candidate) === extension));
  return extensionMatch ?? unsupportedFileType;
}

export function resolveWorkspaceFileTypeById(
  fileTypeId: string | null | undefined,
): WorkspaceFileTypeDefinition {
  if (!fileTypeId) return unsupportedFileType;
  return workspaceFileTypes.find(definition => definition.id === fileTypeId) ?? unsupportedFileType;
}

export function resolveEditorType(path: string, projectRoot?: string): WorkspaceEditorResolution {
  const definition = resolveWorkspaceFileType(path, projectRoot);
  return {
    path: normalizeWorkspacePath(path),
    fileTypeId: definition.id,
    labelKey: definition.labelKey,
    editorId: definition.editorId,
    icon: definition.icon,
    iconTone: definition.iconTone,
    language: definition.language,
    previewable: definition.previewable ?? false,
    folder: definition.folder ?? false,
    diff: definition.diff,
    extension: getPathExtension(path),
  };
}

export interface WorkspaceEntryIconPresentation {
  icon: string;
  tone?: IconTone;
}

/**
 * Tree-row icon (port of resolveEntryIcon minus the registered-source dimming,
 * which needs project registries the explorer ports do not carry).
 */
export function resolveWorkspaceEntryIcon(
  path: string, isDirectory: boolean, isExpanded = false, projectRoot?: string,
): WorkspaceEntryIconPresentation {
  const normalized = normalizeWorkspacePath(path);
  const segments = normalized.split('/').map(segment => segment.toLocaleLowerCase());
  if (isDirectory && segments[segments.length - 1]?.endsWith('.ocobject')) {
    return { icon: 'mdiCubeUnfolded', tone: tone.opencard };
  }
  if (isDirectory) {
    const folderType = resolveWorkspaceFileType(path, projectRoot);
    if (folderType.folder) return { icon: folderType.icon, tone: folderType.iconTone };
    return { icon: isExpanded ? 'mdiFolderOpen' : 'mdiFolder', tone: 'folder' };
  }
  const fileType = resolveWorkspaceFileType(path, projectRoot);
  return { icon: fileType.icon, tone: fileType.iconTone };
}
