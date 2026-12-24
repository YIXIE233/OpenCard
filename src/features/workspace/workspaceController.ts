/**
 * WorkspaceExplorer controller (port of fileSystemService + copyIntoDirectory
 * + projectEntryDrop against typed ports). The TSX component is a thin view:
 * all host capability goes through WorkspaceExplorerPorts, all state lives
 * here, and buildTreeData() projects it into an OcNodeCollection.
 */
import type { OcNodeLanding, OcNodeMoveEvent } from '../../components/standard/ocNode';
import {
  getPathBasename, getPathDirectory, isManagedWorkspacePath, isSameOrDescendantIdentity,
  isValidEntryName, joinWorkspacePath, normalizeWorkspacePath, relativeWorkspacePath,
  splitEntryName, resolveDotSegments, pathIdentity,
} from './workspacePaths';
import type { WorkspaceDirectoryBatch, WorkspaceDirectoryEntry } from './workspaceTree';
import {
  WORKSPACE_DIRECTORY_PAGE_SIZE, buildWorkspaceTreeData,
} from './workspaceTree';
import type {
  WorkspaceTreeBuildResult, WorkspaceTreeLabels,
} from './workspaceTree';
import { resolveEditorType } from './editorResolver';
import type { WorkspaceEditorResolution } from './editorResolver';
import { routeExternalOpenPaths as routeExternalPaths } from './externalOpen';
import type { ExternalOpenRoute } from './externalOpen';

export interface WorkspaceEntryInfo {
  isDirectory: boolean;
  isFile: boolean;
  isSymlink: boolean;
}

export interface WorkspaceExplorerPorts {
  readDirectoryPage(
    path: string, requestId: string, countChildren: boolean, pageSize: number,
  ): Promise<WorkspaceDirectoryBatch>;
  cancelDirectoryPage(requestId: string): void | Promise<void>;
  fileExists(path: string): Promise<boolean>;
  getEntryInfo(path: string): Promise<WorkspaceEntryInfo>;
  createDirectory(path: string): Promise<void>;
  writeTextFile(path: string, content: string): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  trashPath(path: string): Promise<void>;
  revealPath(path: string): Promise<void>;
  openPath(path: string): Promise<void>;
  copyFile(sourcePath: string, targetPath: string): Promise<void>;
}

export interface WorkspaceCopyResult {
  added: string[];
  skipped: string[];
  failed: { path: string; message: string }[];
}

export interface WorkspaceMoveEntry { from: string; to: string }
export interface WorkspaceInternalMovePlan {
  directory: string;
  moves: WorkspaceMoveEntry[];
}
export type WorkspaceInternalMoveResult = WorkspaceInternalMovePlan | 'managed' | 'self' | 'same';

/** One destination for the hover hint, the move and an external copy (empty keys). */
export function planProjectEntryDrop(
  root: string, isDirectory: (key: string) => boolean, { keys, targetKey, position }: OcNodeMoveEvent,
): WorkspaceInternalMoveResult {
  if (!root || (targetKey === null && position !== 'inside')) return 'managed';
  let directory = root;
  if (targetKey !== null) {
    const target = normalizeWorkspacePath(targetKey);
    if (!relativeWorkspacePath(root, target) || resolveDotSegments(target) !== target || isManagedWorkspacePath(root, target)) {
      return 'managed';
    }
    directory = position === 'inside' && isDirectory(target) ? target : getPathDirectory(target) || root;
  }
  const unique = new Map<string, string>();
  for (const key of keys) {
    const path = normalizeWorkspacePath(key);
    if (!relativeWorkspacePath(root, path) || resolveDotSegments(path) !== path) return 'managed';
    if (!isManagedWorkspacePath(root, path)) unique.set(pathIdentity(path), path);
  }
  const sources = [...unique.values()];
  if (keys.length && !sources.length) return 'managed';
  if (sources.some(path => isSameOrDescendantIdentity(directory, path))) return 'self';
  const moves = sources
    .filter(path => !sources.some(parent => parent !== path && isSameOrDescendantIdentity(path, parent)))
    .filter(path => pathIdentity(getPathDirectory(path)) !== pathIdentity(directory))
    .map(from => ({ from, to: joinWorkspacePath(directory, getPathBasename(from)) }));
  return keys.length && !moves.length ? 'same' : { directory, moves };
}

function requireWritable(root: string, path: string): void {
  const normalized = resolveDotSegments(path);
  if (!root || normalized !== normalizeWorkspacePath(path) || !relativeWorkspacePath(root, normalized)
    || isManagedWorkspacePath(root, normalized)) {
    throw new Error('Not a writable project entry: ' + path);
  }
}

/** Validate the entire selection before the first write. A folder carries its descendants with it. */
export function projectTrashRoots(root: string, paths: readonly string[]): string[] {
  const unique = [...new Map(paths.map(p => [pathIdentity(p), normalizeWorkspacePath(p)])).values()];
  for (const path of unique) requireWritable(root, path);
  return unique.filter(p => !unique.some(parent => parent !== p && isSameOrDescendantIdentity(p, parent)));
}

export interface WorkspaceExplorerOptions {
  rootPath: string;
  hideDotFiles?: boolean;
  countChildren?: boolean;
  onOpenEntry?: (path: string, resolution: WorkspaceEditorResolution) => void;
  onOpenExternal?: (route: ExternalOpenRoute) => void;
  labels?: WorkspaceTreeLabels;
}

export const WORKSPACE_DEFAULT_FILE_NAME = 'untitled.ocdocument';
export const WORKSPACE_DEFAULT_FOLDER_NAME = 'new-folder';

let listSequence = 0;

export async function listAllDirectoryEntries(
  ports: WorkspaceExplorerPorts, directory: string,
): Promise<WorkspaceDirectoryEntry[]> {
  const requestId = 'workspace-list:' + (++listSequence);
  const entries: WorkspaceDirectoryEntry[] = [];
  try {
    for (;;) {
      const batch = await ports.readDirectoryPage(directory, requestId, false, WORKSPACE_DIRECTORY_PAGE_SIZE);
      entries.push(...batch.entries);
      if (batch.done) return entries;
    }
  } finally {
    await ports.cancelDirectoryPage(requestId);
  }
}

export async function findAvailableEntryName(
  ports: WorkspaceExplorerPorts, directory: string, desired: string,
): Promise<string> {
  if (!(await ports.fileExists(joinWorkspacePath(directory, desired)))) return desired;
  const parts = splitEntryName(desired);
  for (let n = 2; ; n++) {
    const candidate = parts.stem + ' (' + n + ')' + parts.suffix;
    if (!(await ports.fileExists(joinWorkspacePath(directory, candidate)))) return candidate;
  }
}

/**
 * Port of copyIntoDirectory.copyEntryIntoDirectory: validates the entry name,
 * refuses destinations inside the source, skips symlinks, recurses folders.
 * Invalid names, recursive destinations and symlinks are skips, not I/O failures.
 */
export async function copyEntryIntoDirectory(
  ports: WorkspaceExplorerPorts, sourcePath: string, destinationDir: string,
): Promise<string | null> {
  const name = getPathBasename(sourcePath);
  const destDir = normalizeWorkspacePath(destinationDir);
  if (!isValidEntryName(name) || isSameOrDescendantIdentity(destDir, sourcePath)) return null;
  const targetName = await findAvailableEntryName(ports, destDir, name);
  const target = joinWorkspacePath(destDir, targetName);
  const info = await ports.getEntryInfo(sourcePath);
  if (info.isSymlink) return null;
  if (info.isDirectory) {
    await ports.createDirectory(target);
    for (const entry of await listAllDirectoryEntries(ports, sourcePath)) {
      await copyEntryIntoDirectory(ports, joinWorkspacePath(sourcePath, entry.name), target);
    }
    return target;
  }
  await ports.copyFile(sourcePath, target);
  return target;
}

export async function copyEntriesIntoDirectory(
  ports: WorkspaceExplorerPorts,
  sourcePaths: readonly string[],
  destinationDirectory: string,
  onError?: (path: string, message: string) => void,
): Promise<WorkspaceCopyResult> {
  const result: WorkspaceCopyResult = { added: [], skipped: [], failed: [] };
  for (const source of sourcePaths) {
    try {
      const placed = await copyEntryIntoDirectory(ports, source, destinationDirectory);
      if (placed === null) result.skipped.push(source);
      else result.added.push(placed);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.failed.push({ path: source, message });
      onError?.(source, message);
    }
  }
  return result;
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export class WorkspaceExplorerController {
  readonly ports: WorkspaceExplorerPorts;
  readonly rootPath: string;
  readonly hideDotFiles: boolean;
  readonly countChildren: boolean;
  readonly labels?: WorkspaceTreeLabels;
  entriesByDirectory = new Map<string, readonly WorkspaceDirectoryEntry[]>();
  loadedDirs = new Set<string>();
  loadingDirs = new Set<string>();
  failedDirs = new Map<string, string>();
  typeByPath = new Map<string, WorkspaceDirectoryEntry>();
  expandedKeys = new Set<string>();
  selectedKeys: string[] = [];
  private readonly onOpenEntry?: (path: string, r: WorkspaceEditorResolution) => void;
  private readonly onOpenExternal?: (route: ExternalOpenRoute) => void;
  private readonly inFlight = new Map<string, Promise<void>>();

  constructor(ports: WorkspaceExplorerPorts, options: WorkspaceExplorerOptions) {
    this.ports = ports;
    this.rootPath = resolveDotSegments(options.rootPath);
    this.hideDotFiles = options.hideDotFiles ?? true;
    this.countChildren = options.countChildren ?? true;
    this.labels = options.labels;
    this.onOpenEntry = options.onOpenEntry;
    this.onOpenExternal = options.onOpenExternal;
  }

  private nextRequestId(): string {
    return 'workspace-explorer:' + (++listSequence);
  }

  private writableChild(directory: string, name: string): string {
    if (!isValidEntryName(name)) throw new Error('Invalid entry name: ' + name);
    const target = joinWorkspacePath(directory, name);
    requireWritable(this.rootPath, target);
    return target;
  }

  /** Paginated directory load: 256-entry pages until done, always cancelled after. */
  loadDirectory(directory: string): Promise<void> {
    const dir = normalizeWorkspacePath(directory);
    const active = this.inFlight.get(dir);
    if (active) return active;
    if (this.loadedDirs.has(dir)) return Promise.resolve();
    const pending = this.readPages(dir).finally(() => this.inFlight.delete(dir));
    this.inFlight.set(dir, pending);
    return pending;
  }

  private async readPages(dir: string): Promise<void> {
    this.loadingDirs.add(dir);
    const requestId = this.nextRequestId();
    const entries: WorkspaceDirectoryEntry[] = [];
    try {
      for (;;) {
        const batch = await this.ports.readDirectoryPage(dir, requestId, this.countChildren, WORKSPACE_DIRECTORY_PAGE_SIZE);
        for (const entry of batch.entries) {
          if (!isValidEntryName(entry.name)) continue;
          entries.push(entry);
        }
        if (batch.done) break;
      }
      const names = new Set(entries.map(entry => entry.name));
      const previous = this.entriesByDirectory.get(dir) ?? [];
      const removed = previous.filter(entry => !names.has(entry.name)).map(entry => joinWorkspacePath(dir, entry.name));
      if (removed.length) this.forget(removed);
      this.entriesByDirectory.set(dir, entries);
      for (const entry of entries) {
        this.typeByPath.set(joinWorkspacePath(dir, entry.name), entry);
      }
      this.loadedDirs.add(dir);
      this.failedDirs.delete(dir);
    } catch (error) {
      this.failedDirs.set(dir, errorMessage(error));
      throw error;
    } finally {
      this.loadingDirs.delete(dir);
      try { await this.ports.cancelDirectoryPage(requestId); } catch { /* best effort */ }
    }
  }

  loadRoot(): Promise<void> {
    return this.loadDirectory(this.rootPath);
  }

  async refreshDirectory(directory: string): Promise<void> {
    const dir = normalizeWorkspacePath(directory);
    // A preceding read may have started before the mutation that requested this refresh.
    await this.inFlight.get(dir)?.catch(() => {});
    this.loadedDirs.delete(dir);
    await this.loadDirectory(dir);
  }

  async refreshAllLoaded(): Promise<void> {
    const dirs = [this.rootPath, ...this.loadedDirs].filter((d, i, all) => all.indexOf(d) === i);
    for (const dir of dirs) {
      if (dir === this.rootPath || this.loadedDirs.has(dir)) {
        try { await this.refreshDirectory(dir); } catch { /* recorded in failedDirs */ }
      }
    }
  }

  async ensureExpanded(path: string): Promise<void> {
    const key = normalizeWorkspacePath(path);
    this.expandedKeys.add(key);
    if (this.typeByPath.get(key)?.isDirectory) await this.loadDirectory(key);
  }

  setExpandedKeys(keys: readonly string[]): void {
    this.expandedKeys = new Set(keys.map(k => normalizeWorkspacePath(k)));
  }

  setSelectedKeys(keys: readonly string[]): void {
    this.selectedKeys = [...keys];
  }

  selectedDirectory(): string {
    for (const key of this.selectedKeys) {
      if (this.typeByPath.get(key)?.isDirectory) return key;
    }
    const first = this.selectedKeys[0];
    return first ? getPathDirectory(first) || this.rootPath : this.rootPath;
  }

  buildTreeData(): WorkspaceTreeBuildResult {
    return buildWorkspaceTreeData({
      rootPath: this.rootPath,
      entriesByDirectory: this.entriesByDirectory,
      loadedDirs: this.loadedDirs,
      loadingDirs: this.loadingDirs,
      failedDirs: this.failedDirs,
      hideDotFiles: this.hideDotFiles,
      selectedKeys: this.selectedKeys,
      expandedKeys: [...this.expandedKeys],
      labels: this.labels,
    });
  }

  private remapPaths(oldPath: string, newPath: string): void {
    const remap = (p: string): string => {
      if (p === oldPath) return newPath;
      return p.startsWith(oldPath + '/') ? newPath + p.slice(oldPath.length) : p;
    };
    this.selectedKeys = this.selectedKeys.map(remap);
    this.expandedKeys = new Set([...this.expandedKeys].map(remap));
    const remappedTypes = new Map<string, WorkspaceDirectoryEntry>();
    for (const [p, info] of this.typeByPath) remappedTypes.set(remap(p), info);
    this.typeByPath = remappedTypes;
    this.entriesByDirectory = new Map([...this.entriesByDirectory].map(([path, entries]) => [remap(path), entries]));
    this.loadedDirs = new Set([...this.loadedDirs].map(remap));
  }

  async createFile(directory: string, name = WORKSPACE_DEFAULT_FILE_NAME): Promise<string> {
    const dir = normalizeWorkspacePath(directory);
    const target = this.writableChild(dir, name);
    if (await this.ports.fileExists(target)) throw new Error('File already exists: ' + target);
    await this.ports.writeTextFile(target, '');
    await this.refreshDirectory(dir);
    return target;
  }

  async createFolder(directory: string, name = WORKSPACE_DEFAULT_FOLDER_NAME): Promise<string> {
    const dir = normalizeWorkspacePath(directory);
    const target = this.writableChild(dir, name);
    if (await this.ports.fileExists(target)) throw new Error('Folder already exists: ' + target);
    await this.ports.createDirectory(target);
    await this.refreshDirectory(dir);
    return target;
  }

  async createFileWithAvailableName(
    directory: string, name = WORKSPACE_DEFAULT_FILE_NAME,
  ): Promise<string> {
    const dir = normalizeWorkspacePath(directory);
    this.writableChild(dir, name);
    const available = await findAvailableEntryName(this.ports, dir, name);
    await this.ports.writeTextFile(joinWorkspacePath(dir, available), '');
    await this.refreshDirectory(dir);
    return joinWorkspacePath(dir, available);
  }

  async createFolderWithAvailableName(
    directory: string, name = WORKSPACE_DEFAULT_FOLDER_NAME,
  ): Promise<string> {
    const dir = normalizeWorkspacePath(directory);
    this.writableChild(dir, name);
    const available = await findAvailableEntryName(this.ports, dir, name);
    await this.ports.createDirectory(joinWorkspacePath(dir, available));
    await this.refreshDirectory(dir);
    return joinWorkspacePath(dir, available);
  }

  async renameEntry(path: string, newName: string): Promise<string> {
    const name = newName.trim();
    if (!isValidEntryName(name)) throw new Error('Invalid entry name: ' + newName);
    const source = normalizeWorkspacePath(path);
    requireWritable(this.rootPath, source);
    const parent = getPathDirectory(source);
    const target = this.writableChild(parent, name);
    if (target === source) return source;
    if (await this.ports.fileExists(target)) throw new Error('Target already exists: ' + target);
    await this.ports.rename(source, target);
    this.remapPaths(source, target);
    await this.refreshDirectory(parent);
    return target;
  }

  /** Trash = move to the system trash (never a recursive delete), managed paths refused. */
  async trashEntries(paths: readonly string[]): Promise<string[]> {
    const targets = projectTrashRoots(this.rootPath, paths);
    const parents = new Set<string>();
    const completed: string[] = [];
    try {
      for (const target of targets) {
        await this.ports.trashPath(target);
        completed.push(target);
        parents.add(getPathDirectory(target));
      }
    } finally {
      this.forget(completed);
      for (const parent of parents) await this.refreshDirectory(parent);
    }
    return completed;
  }

  private forget(targets: readonly string[]): void {
    const removed = (path: string) => targets.some(target => isSameOrDescendantIdentity(path, target));
    this.selectedKeys = this.selectedKeys.filter(k => !removed(k));
    for (const path of this.typeByPath.keys()) {
      if (!removed(path)) continue;
      this.typeByPath.delete(path);
      this.entriesByDirectory.delete(path);
      this.loadedDirs.delete(path);
      this.expandedKeys.delete(path);
      this.failedDirs.delete(path);
    }
  }

  revealEntry(path: string): Promise<void> {
    return this.ports.revealPath(normalizeWorkspacePath(path));
  }

  openWithDefaultAppEntry(path: string): Promise<void> {
    return this.ports.openPath(normalizeWorkspacePath(path));
  }

  planInternalMove(keys: readonly string[], landing?: OcNodeLanding | null): WorkspaceInternalMoveResult {
    return planProjectEntryDrop(this.rootPath, path => !!this.typeByPath.get(path)?.isDirectory, {
      keys, targetKey: landing?.targetKey ?? null, position: landing?.position ?? 'inside',
    });
  }

  async moveEntries(plan: WorkspaceInternalMovePlan): Promise<void> {
    const parents = new Set<string>([plan.directory]);
    const seen = new Set<string>();
    for (const { from, to } of plan.moves) {
      requireWritable(this.rootPath, from);
      requireWritable(this.rootPath, to);
      if (isSameOrDescendantIdentity(to, from) || seen.has(pathIdentity(to)) || await this.ports.fileExists(to)) {
        throw new Error('Move refused: ' + to);
      }
      seen.add(pathIdentity(to));
    }
    try {
      for (const move of plan.moves) {
        await this.ports.rename(move.from, move.to);
        this.remapPaths(move.from, move.to);
        parents.add(getPathDirectory(move.from));
      }
    } finally {
      for (const parent of parents) await this.refreshDirectory(parent);
    }
  }

  async applyMove(keys: readonly string[], landing?: OcNodeLanding | null): Promise<void> {
    const plan = this.planInternalMove(keys, landing);
    if (typeof plan === 'string') throw new Error('Move refused: ' + plan);
    await this.moveEntries(plan);
  }

  /** Drag-and-drop import of OS files: copy (never move) into the landing directory. */
  async importExternalFiles(
    sourcePaths: readonly string[], landing?: OcNodeLanding | null,
    onError?: (path: string, message: string) => void,
  ): Promise<WorkspaceCopyResult> {
    const plan = this.planInternalMove([], landing);
    if (typeof plan === 'string') throw new Error('Invalid drop destination');
    const { directory } = plan;
    for (const source of sourcePaths) this.writableChild(directory, getPathBasename(source));
    const result = await copyEntriesIntoDirectory(this.ports, sourcePaths, directory, onError);
    const touched = new Set([directory, ...result.added.map(p => getPathDirectory(p))]);
    for (const dir of touched) await this.refreshDirectory(dir);
    return result;
  }

  /** Directories expand; files resolve to their exact editor and notify onOpenEntry. */
  async openEntry(path: string): Promise<WorkspaceEditorResolution | undefined> {
    const key = normalizeWorkspacePath(path);
    const resolution = resolveEditorType(key, this.rootPath);
    if (this.typeByPath.get(key)?.isDirectory && !resolution.folder) {
      await this.ensureExpanded(key);
      return undefined;
    }
    this.onOpenEntry?.(key, resolution);
    return resolution;
  }

  /**
   * External-open entry point (CLI args / OS file association): in-project
   * cards and managed JSON open in their editors, everything else is routed
   * to onOpenExternal with its classified kind.
   */
  routeExternalOpenPaths(paths: readonly string[], cwd?: string): ExternalOpenRoute[] {
    const routes = routeExternalPaths(paths, cwd);
    for (const route of routes) {
      const relative = relativeWorkspacePath(this.rootPath, route.path);
      const inside = relative !== null && relative !== '';
      if (inside && (route.kind === 'card' || route.kind === 'project-resource')) {
        this.onOpenEntry?.(route.path, route.resolution);
      } else {
        this.onOpenExternal?.(route);
      }
    }
    return routes;
  }
}

export { WORKSPACE_DIRECTORY_PAGE_SIZE };
