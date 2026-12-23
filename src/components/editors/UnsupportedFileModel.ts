/**
 * Model for the native UnsupportedFileEditor (port of the Vue editor in
 * main/opencard-app). Pure helpers only: display naming, absolute path
 * resolution, file-type presentation subset, and the host port contract.
 * The component itself never touches the filesystem; the parent wires
 * readTextFile/openWithDefaultApp to the Rust host.
 */

export interface UnsupportedFileLabels {
  title: string;
  description: string;
  openReadonly: string;
  openWithSystem: string;
  readFailed: string;
  systemOpenFailed: string;
}

/** Exact en-US locale strings (src/locales/en-US.part2.ts unsupportedFile). */
export const DEFAULT_UNSUPPORTED_FILE_LABELS: UnsupportedFileLabels = {
  title: 'This file cannot be opened with a built-in editor',
  description: 'OpenCard has no built-in editor for “{name}”. You can try viewing it as read-only text or' +
    ' open it with the system default app.',
  openReadonly: 'View as Read-Only Text',
  openWithSystem: 'Open with System Default',
  readFailed: 'This file could not be read as text.',
  systemOpenFailed: 'The system default app could not open this file.',
};

export interface UnsupportedFilePort {
  readTextFile(path: string): Promise<string>;
  openWithDefaultApp(path: string): Promise<void>;
}

export interface UnsupportedFilePresentation {
  id: string;
  icon: string;
  tone?: string;
}

/** Presentation subset of features/workspace/model/fileTypes.ts (icon/tone). */
const PRESENTATIONS: ReadonlyArray<{
  id: string;
  extensions?: string[];
  fileNames?: string[];
  icon: string;
  tone?: string;
}> = [
  { id: 'opencard', extensions: ['ocdocument'], icon: 'mdiCardsOutline', tone: 'file-opencard' },
  { id: 'opencard-resource-package', extensions: ['ocpack'], icon: 'mdiPackageVariantClosed', tone: 'file-opencard' },
  { id: 'opencard-custom-block', extensions: ['ocblock'], icon: 'mdiToyBrickOutline', tone: 'block-simple-container' },
  {
    id: 'json', extensions: ['json'], icon: 'mdiCodeJson', tone: 'file-json',
    fileNames: ['package-lock.json', 'tsconfig.json', 'jsconfig.json'],
  },
  { id: 'markdown', extensions: ['md'], fileNames: ['readme.md'], icon: 'mdiLanguageMarkdownOutline', tone: 'file-markdown' },
  { id: 'typescript', extensions: ['ts', 'tsx'], fileNames: ['vite.config.ts'], icon: 'mdiLanguageTypescript', tone: 'file-typescript' },
  { id: 'javascript', extensions: ['js', 'jsx', 'mjs', 'cjs'], icon: 'mdiLanguageJavascript', tone: 'file-javascript' },
  { id: 'vue', extensions: ['vue'], icon: 'mdiVuejs', tone: 'file-vue' },
  { id: 'html', extensions: ['html'], icon: 'mdiLanguageHtml5', tone: 'file-html' },
  { id: 'css', extensions: ['css', 'scss', 'sass', 'less'], icon: 'mdiLanguageCss3', tone: 'file-css' },
  { id: 'font', extensions: ['woff', 'woff2', 'ttf', 'otf', 'ttc', 'otc'], icon: 'mdiFormatFont', tone: 'active' },
  { id: 'image', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'], icon: 'mdiFileImageOutline', tone: 'file-image' },
  { id: 'pdf', extensions: ['pdf'], icon: 'mdiFilePdfBox', tone: 'danger' },
  { id: 'plaintext', extensions: ['txt'], icon: 'mdiCardTextOutline', tone: 'muted' },
  { id: 'env', fileNames: ['.env', '.env.local', '.env.development', '.env.production'], icon: 'mdiFileKeyOutline', tone: 'warning' },
  { id: 'gitignore', fileNames: ['.gitignore', '.gitattributes'], icon: 'mdiSourceBranch', tone: 'danger' },
];

const DEFAULT_PRESENTATION: UnsupportedFilePresentation = {
  id: 'unsupported',
  icon: 'mdiFileOutline',
  tone: 'muted',
};

function baseName(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const segments = normalized.split('/');
  return segments[segments.length - 1] ?? normalized;
}

function extensionOf(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).trim().toLowerCase();
}

export function resolveUnsupportedFilePresentation(path: string): UnsupportedFilePresentation {
  const name = baseName(path).toLowerCase();
  const byName = PRESENTATIONS.find((entry) =>
    entry.fileNames?.some((fileName) => fileName.toLowerCase() === name));
  if (byName) return { id: byName.id, icon: byName.icon, tone: byName.tone };
  const extension = extensionOf(path);
  const byExtension = PRESENTATIONS.find((entry) => entry.extensions?.includes(extension));
  if (byExtension) return { id: byExtension.id, icon: byExtension.icon, tone: byExtension.tone };
  return DEFAULT_PRESENTATION;
}

export function formatUnsupportedDescription(template: string, name: string): string {
  return template.split('{name}').join(name);
}

/** Parity: session name, else basename of the path, else the path itself. */
export function resolveUnsupportedDisplayName(name: string | undefined, path: string): string {
  return name || baseName(path) || path;
}

/** Parity: keep drive-letter/posix absolute paths, else join under the root. */
export function resolveUnsupportedAbsolutePath(path: string, resourceRootPath?: string): string {
  if (/^[a-z]:[/\\]/i.test(path) || path.startsWith('/')) return path;
  const root = resourceRootPath?.replace(/[/\\]+$/, '');
  return root ? root + '/' + path : path;
}

export interface UnsupportedFileEditorPresentation {
  title: string;
  description: string;
  icon: string;
  iconTone?: string;
}

/** Parity with the Vue defineExpose presentation the editor host consumes. */
export function unsupportedFileEditorPresentation(input: {
  displayName: string;
  labels: UnsupportedFileLabels;
  filePresentation: UnsupportedFilePresentation;
}): UnsupportedFileEditorPresentation {
  return {
    title: input.displayName,
    description: input.labels.title,
    icon: input.filePresentation.icon,
    iconTone: input.filePresentation.tone,
  };
}
