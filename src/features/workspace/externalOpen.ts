/**
 * External-open routing (port of src-tauri external_open.rs union the TS
 * externalOpenService.classifyExternalOpenPath). Accepts the four OpenCard
 * package extensions plus the managed .opencard JSON files; relative paths
 * resolve against the process cwd and every path is slash-normalized, which
 * covers Windows drive paths and UNC shares alike.
 */
import {
  getPathExtension, isAbsoluteWorkspacePath,
  normalizeWorkspacePath, resolveWorkspacePath, resolveDotSegments,
} from './workspacePaths';
import { resolveEditorType } from './editorResolver';
import type { WorkspaceEditorResolution } from './editorResolver';

export type ExternalOpenRouteKind =
  | 'card' | 'custom-block' | 'resource-package' | 'template' | 'project-resource';

export interface ExternalOpenRoute {
  path: string;
  kind: ExternalOpenRouteKind;
  resolution: WorkspaceEditorResolution;
}

export const EXTERNAL_OPEN_EXTENSIONS: readonly string[] = [
  'ocdocument', 'ocblock', 'ocpack', 'octemplate',
];

export const PROJECT_INTERNAL_JSON_NAMES: readonly string[] = [
  'project.json', 'fonts.json', 'locale.json', 'manifest.json',
];

const EXTENSION_KIND: Readonly<Record<string, ExternalOpenRouteKind>> = {
  ocdocument: 'card',
  ocblock: 'custom-block',
  ocpack: 'resource-package',
  octemplate: 'template',
};

export function classifyExternalOpenPath(path: string): ExternalOpenRouteKind | null {
  const normalized = resolveDotSegments(path);
  const internal = normalized.toLowerCase().split(/(?:^|\/)\.opencard\//);
  if (internal.length > 1) {
    const name = internal[internal.length - 1]!;
    if (PROJECT_INTERNAL_JSON_NAMES.includes(name) || /^(fonts\/fonts|blocks\/blocks|icons\/[^/]+\/icon-set)\.json$/.test(name)) {
      return 'project-resource';
    }
  }
  const extension = getPathExtension(normalized);
  return EXTERNAL_OPEN_EXTENSIONS.includes(extension) ? EXTENSION_KIND[extension]! : null;
}

export function isSupportedExternalOpenPath(path: string): boolean {
  return classifyExternalOpenPath(path) !== null;
}

export function filterSupportedExternalOpenPaths(paths: readonly string[]): string[] {
  return paths.filter(path => classifyExternalOpenPath(path) !== null);
}

/**
 * Port of the Rust collect_supported_paths: keep supported args only,
 * resolve relative ones against cwd, slash-normalize the survivors.
 */
export function collectSupportedExternalOpenPaths(
  args: readonly string[], cwd: string,
): string[] {
  const collected: string[] = [];
  for (const arg of args) {
    const resolved = isAbsoluteWorkspacePath(arg)
      ? resolveDotSegments(arg)
      : resolveWorkspacePath(cwd, arg);
    if (classifyExternalOpenPath(resolved) !== null) collected.push(resolved);
  }
  return collected;
}

export function routeExternalOpenPaths(
  paths: readonly string[], cwd?: string,
): ExternalOpenRoute[] {
  const resolved = cwd === undefined
    ? paths.map(path => isAbsoluteWorkspacePath(path) ? resolveDotSegments(path) : normalizeWorkspacePath(path))
    : collectSupportedExternalOpenPaths(paths, cwd);
  const routes: ExternalOpenRoute[] = [];
  for (const path of resolved) {
    const kind = classifyExternalOpenPath(path);
    if (kind === null) continue;
    routes.push({ path, kind, resolution: resolveEditorType(path) });
  }
  return routes;
}
