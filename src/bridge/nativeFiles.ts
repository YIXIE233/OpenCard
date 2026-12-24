import { computed, signal } from 'nsh';
import { FileDialog } from 'nsh/desktop';
import type { OcWorkspaceSession } from 'opencard-native';
import type { EditorTab } from '../features/app-state';
import type { ProjectTemplate, ProjectTemplateHost } from '../features/project-templates';
import { builtinTemplates, isProjectCoverPath, parseProjectTemplateManifest, TUTORIAL_TEMPLATE_KEY } from '../features/project-templates';
import { resolveEditorType } from '../features/workspace/editorResolver';
import { copyEntriesIntoDirectory, findAvailableEntryName } from '../features/workspace/workspaceController';
import type { WorkspaceCopyResult, WorkspaceExplorerPorts } from '../features/workspace/workspaceController';
import { buildWorkspaceTreeData } from '../features/workspace/workspaceTree';
import type { WorkspaceDirectoryBatch, WorkspaceDirectoryEntry } from '../features/workspace/workspaceTree';
import {
  getPathBasename as basename, getPathDirectory as dirname, isManagedWorkspacePath, isProjectIndexSkippedPath, isValidEntryName,
  isSameOrDescendantIdentity, joinWorkspacePath as join, normalizeWorkspacePath as normalize,
  relativeWorkspacePath, resolveWorkspacePath, splitEntryName,
} from '../features/workspace/workspacePaths';
import type { WorkspaceFileAction as FileAction } from '../features/shell/ports';
import { publishAppOutput } from '../features/logging/appOutput';
import { inspectPackage, projectPackageCatalog } from './nativePackages';

export { basename, dirname, join, normalize };

export function localPath(ws: Pick<OcWorkspaceSession, 'fileUriToLocalPath'>, value: string) {
  // Never unescape an OS path. A literal "%20" is a valid part of a filename.
  return normalize(/^file:/i.test(value) ? ws.fileUriToLocalPath(value) : value);
}

export function imageUrl(path: string) {
  if (!path) return '';
  const normalized = normalize(path);
  const prefix = normalized.startsWith('//') ? 'file:' : normalized.startsWith('/') ? 'file://' : 'file:///';
  return prefix + encodeURI(normalized).replace(/#/g, '%23').replace(/\?/g, '%3F');
}

export function recentSnapshot(ws: Pick<OcWorkspaceSession, 'fileKind' | 'readFile'>, path: string) {
  if (ws.fileKind(path) !== 'directory') return { available: false };
  const config = join(path, '.opencard/project.json');
  try {
    if (ws.fileKind(config) === 'file') {
      const { cover } = JSON.parse(ws.readFile(config));
      if (typeof cover === 'string' && isProjectCoverPath(cover) && !/[\u0000-\u001f\u007f]/.test(cover)) {
        let file = path;
        const parts = normalize(cover.trim()).split('/');
        for (const part of parts.slice(0, -1)) {
          file = join(file, part);
          if (ws.fileKind(file) !== 'directory') return { available: true };
        }
        file = join(file, parts[parts.length - 1]!);
        if (ws.fileKind(file) === 'file') return { available: true, cover: imageUrl(file) };
      }
    }
  } catch { /* A damaged cover or manifest must not disable an otherwise accessible project. */ }
  return { available: true };
}

export function entries(ws: OcWorkspaceSession, path: string): WorkspaceDirectoryEntry[] {
  return JSON.parse(ws.files(path));
}

export function paths(ws: OcWorkspaceSession, root: string, prefix = ''): string[] {
  const result: string[] = [];
  for (const item of entries(ws, join(root, prefix))) {
    if (['.git', '.opencard-cache'].includes(item.name)) continue;
    const path = prefix ? join(prefix, item.name) : item.name;
    if (item.isFile) result.push(path);
    if (item.isDirectory) result.push(...paths(ws, root, path));
  }
  return result;
}

export function tabFor(root: string, target: string): EditorTab {
  const absolute = resolveWorkspacePath(root, target);
  const path = root ? relativeWorkspacePath(root, absolute) ?? absolute : absolute;
  const info = resolveEditorType(path, root);
  const editorId = info.extension === 'ocblock' ? 'card-designer' : info.editorId;
  return { id: path, path, title: basename(path), editorId };
}

export function projectRoot(ws: OcWorkspaceSession, path: string) {
  const parent = dirname(path);
  let dir = parent;
  while (dir) {
    if (ws.fileKind(join(dir, '.opencard/project.json'))) return dir;
    const next = dirname(dir);
    if (next === dir) break;
    dir = next;
  }
  return parent;
}

export function explorer(ws: OcWorkspaceSession, root: () => string, hideDotFiles: () => boolean,
  rename: (relative: string, name: string) => readonly string[]) {
  const expanded = new Set<string>();
  const folders = new Map<string, WorkspaceDirectoryEntry[]>();
  const failedDirs = new Map<string, string>();
  const revision = signal(0);
  const tree = computed(() => { revision(); return build(); });
  const catalog = projectPackageCatalog(ws);
  let seq = 0;
  let projectEpoch = 0;
  let generation = 0;
  let indexing: Promise<void> | undefined;
  let disposed = false;

  function build() {
    return buildWorkspaceTreeData({
      rootPath: root(), entriesByDirectory: folders, loadedDirs: new Set(folders.keys()),
      loadingDirs: new Set(), failedDirs, hideDotFiles: !!root() && hideDotFiles(), expandedKeys: [...expanded],
    }).data;
  }
  function load(dir: string) {
    const relative = relativeWorkspacePath(root(), dir);
    if (relative === null || isProjectIndexSkippedPath(relative)) return;
    const id = 'explorer-' + (++seq);
    const children: WorkspaceDirectoryEntry[] = [];
    try {
      for (;;) {
        const batch: WorkspaceDirectoryBatch = JSON.parse(ws.readProjectDirectory(dir, id, true));
        children.push(...batch.entries.filter(e => e.name !== '.git' && !e.isSymlink));
        if (batch.done) break;
      }
      folders.set(dir, children);
      failedDirs.delete(dir);
    } finally { ws.cancelProjectDirectory(id); }
  }
  // Search warms the existing directory cache, never the user's expanded-directory list.
  async function indexUnread(project: string, epoch: number) {
    const current = () => !disposed && epoch === generation && root() === project;
    const queue = [project];
    let changed = false;
    for (const dir of queue) {
      if (!current()) return;
      if (!folders.has(dir)) {
        const id = 'explorer-' + (++seq);
        const children: WorkspaceDirectoryEntry[] = [];
        try {
          for (;;) {
            const page = await ws.readProjectIndexPage(dir, id);
            if (!current()) return;
            children.push(...page.entries.filter(entry => !entry.isSymlink && entry.name !== '.git'));
            if (page.done) break;
          }
          // An explicit expand may already have supplied a more recent listing.
          if (!folders.has(dir)) folders.set(dir, children);
        } catch (error) {
          if (!current()) return;
          if (!folders.has(dir)) {
            failedDirs.set(dir, String(error));
            publishAppOutput({ severity: 'error', message: 'OC-E2005 ' + dir + ': ' + String(error) });
          }
        } finally {
          if (!disposed && root() === project) ws.cancelProjectDirectory(id);
        }
        changed = true;
      }
      for (const entry of folders.get(dir) ?? []) {
        if (!entry.isDirectory) continue;
        const path = join(dir, entry.name);
        const relative = relativeWorkspacePath(project, path);
        if (relative && !isProjectIndexSkippedPath(relative)) queue.push(path);
      }
    }
    if (changed && current()) revision.update(n => n + 1);
  }
  function loadProjectTree() {
    if (!disposed && root()) return indexing ??= indexUnread(root(), generation);
  }
  function dispose() { disposed = true; catalog.clear(); }
  // Capture before opening a native picker: reopening the same folder creates a different project.
  function captureProject() {
    const project = root();
    const epoch = projectEpoch;
    return () => !disposed && !!project && epoch === projectEpoch && project === root();
  }
  function refresh(changes?: readonly string[] | 'activated') {
    ++generation;
    indexing = undefined;
    folders.clear();
    failedDirs.clear();
    if (root()) {
      load(root());
      for (const dir of expanded) if (ws.fileKind(dir) === 'directory') load(dir);
      const dir = join(root(), '.opencard/packages');
      // The management tree is independent of dot-file visibility and the file tree's expanded keys.
      if (changes === 'activated') void catalog.reload(root(), false);
      else if (!changes || changes.some(path => {
        const key = resolveWorkspacePath(root(), path);
        return isSameOrDescendantIdentity(key, dir) || isSameOrDescendantIdentity(dir, key);
      })) {
        void catalog.reload(root(), true);
      }
    }
    revision.update(n => n + 1);
  }
  function reset(dirs: readonly string[], changes?: readonly string[] | 'activated') {
    if (!changes || changes === 'activated') ++projectEpoch;
    if (changes === 'activated' || !root()) catalog.clear();
    expanded.clear();
    for (const dir of dirs) {
      const path = resolveWorkspacePath(root(), dir);
      if (relativeWorkspacePath(root(), path)) expanded.add(path);
    }
    refresh(changes);
  }
  function expand(path: string, open: boolean) {
    if (open) { expanded.add(path); load(path); }
    else expanded.delete(path);
    revision.update(n => n + 1);
  }
  async function fileAction(action: FileAction, key: string, name?: string) {
    const dir = key || root();
    if (!dir || (key && !relativeWorkspacePath(root(), key))) throw new Error('Select a project folder first');
    if (action === 'reveal') return ws.revealPath(key);
    if (action === 'open-external') return ws.openPath(key);
    if (action === 'trash' || action === 'rename') {
      if (!key || isManagedWorkspacePath(root(), key)) throw new Error('Protected project file');
      if (action === 'rename') {
        const trimmed = name?.trim();
        if (!trimmed || trimmed === basename(key)) return;
        if (!isValidEntryName(trimmed)) throw new Error('Invalid entry name');
        reset(rename(relativeWorkspacePath(root(), key)!, trimmed), [key]);
        return join(dirname(key), trimmed);
      }
      ws.trashPath(key);
      for (const dir of expanded) if (relativeWorkspacePath(key, dir) !== null) expanded.delete(dir);
      refresh([key]);
      return;
    }
    const op = { 'new-text': 'create', 'new-markdown': 'create', 'new-open-card': 'create-card',
      'new-state': 'create-state', 'new-folder': 'create-folder' }[action];
    if (typeof op !== 'string') throw new Error('Unknown file action');
    if (!name || !isValidEntryName(name)) throw new Error('Invalid entry name');
    if (isManagedWorkspacePath(root(), dir) || ws.fileKind(dir) !== 'directory') throw new Error('Invalid project folder');
    const { stem, suffix } = action === 'new-folder' ? { stem: name, suffix: '' } : splitEntryName(name);
    let file = join(dir, name);
    for (let i = 2; ws.fileKind(file); ++i) file = join(dir, stem + ' ' + i + suffix);
    ws.fileAction(op, file, action === 'new-open-card' ? name : '');
    refresh([file]);
    return file;
  }
  const copyPorts: WorkspaceExplorerPorts = {
    // External sources are outside the active project's paged directory reader.
    async readDirectoryPage(path) { return { entries: entries(ws, path), done: true }; },
    cancelDirectoryPage() {},
    async fileExists(path) { return !!ws.fileKind(path); },
    async getEntryInfo(path) {
      const kind = ws.fileKind(path);
      return { isDirectory: kind === 'directory', isFile: kind === 'file', isSymlink: kind === 'symlink' };
    },
    async createDirectory(path) { ws.fileAction('mkdir', path, ''); },
    async copyFile(source, target) { ws.fileAction('copy-new', target, source); },
    async rename(path, target) { ws.fileAction('rename', path, basename(target)); },
    async writeTextFile(path, text) { ws.fileAction('write', path, text); },
    async revealPath(path) { ws.revealPath(path); },
    async openPath(path) { ws.openPath(path); },
    async trashPath(path) { ws.trashPath(path); },
  };
  async function importFiles(uris: readonly string[], dir: string) {
    const project = root();
    const current = captureProject();
    if (!project || resolveWorkspacePath(project, dir) !== dir || relativeWorkspacePath(project, dir) === null
      || ws.fileKind(dir) !== 'directory') return;
    // A drop on an archive lands beside it. The package folder itself still cannot be renamed,
    // trashed or used as a direct drop target by the tree's planner.
    if (isManagedWorkspacePath(project, dir)
      && (dir !== join(project, '.opencard/packages') || ws.fileKind(dirname(dir)) !== 'directory')) return;
    const sources: string[] = [];
    const invalid: WorkspaceCopyResult['failed'] = [];
    for (const uri of uris) {
      try { sources.push(localPath(ws, uri)); }
      catch (error) { invalid.push({ path: uri, message: String(error) }); }
    }
    const result = await copyEntriesIntoDirectory(copyPorts, sources, dir);
    result.failed.push(...invalid);
    if (current() && (result.added.length || result.failed.length)) refresh([dir]);
    return result;
  }
  async function installProjectPackage(source: string, current = captureProject()) {
    if (!current()) return;
    const project = root();
    const name = basename(source);
    if (!isValidEntryName(name) || !/\.ocpack$/i.test(name) || ws.fileKind(source) !== 'file') {
      throw new Error('Invalid package source');
    }
    await inspectPackage(ws, source);
    if (!current()) return;
    const meta = join(project, '.opencard');
    const dir = join(meta, 'packages');
    for (const path of [meta, dir]) {
      const kind = ws.fileKind(path);
      if (kind && kind !== 'directory') throw new Error('Invalid package directory');
    }
    const target = join(dir, await findAvailableEntryName(copyPorts, dir, name));
    if (!current()) return;
    ws.fileAction('mkdir', dir, '');
    ws.fileAction('copy-new', target, source);
    refresh([target]);
    return target;
  }
  return { files: tree, refresh, expand, reset, fileAction, importFiles, loadProjectTree, dispose,
    projectPackages: catalog.snapshot, captureProject, installProjectPackage };
}

export async function importPackage(ws: OcWorkspaceSession, path: string, folder: string) {
  const name = basename(path);
  if (!isValidEntryName(name) || !/\.ocpack$/i.test(name)) throw new Error('Invalid package name');
  const pkg = JSON.parse(await ws.packInspect(path));
  const target = join(folder, name);
  if (ws.fileKind(target)) {
    const existing = JSON.parse(await ws.packInspect(target));
    if (!pkg.fingerprint || existing.fingerprint !== pkg.fingerprint) throw new Error('A different package already uses this name');
    return;
  }
  ws.fileAction('mkdir', folder, '');
  ws.fileAction('copy-new', target, path);
}

export function templates(ws: OcWorkspaceSession, home: string) {
  const folder = join(home, 'templates');
  const packages = join(home, 'packages');
  function template(raw: string): ProjectTemplate {
    const manifest = parseProjectTemplateManifest(JSON.parse(raw));
    if (!manifest) throw new Error('Invalid template manifest');
    const rootPath = join(folder, manifest.id);
    return { ...manifest, key: 'user:' + manifest.id, source: 'user', rootPath, contentPath: join(rootPath, 'content'),
      coverPaths: manifest.covers ?? [] };
  }
  const host: ProjectTemplateHost = {
    async loadCatalog() {
      const templates = builtinTemplates();
      const warnings = [];
      for (const item of entries(ws, folder).filter(e => e.isDirectory)) {
        const path = join(join(folder, item.name), 'template.json');
        try { templates.push(template(ws.readFile(path))); }
        catch (e) { warnings.push({ path, reason: String(e) }); }
      }
      return { templates, warnings };
    },
    pickParentDirectory: title => FileDialog.openFolder({ title }),
    pickTemplatePackage: title => FileDialog.openFile({ title }),
    pickExportPath: (fileName, title) => FileDialog.saveFile({ fileName, title }),
    async importTemplate(path) { return template(ws.templateArchive(home, path, true)); },
    async exportTemplate(request) { return ws.templateArchive(home, JSON.stringify(request), false); },
    async deleteTemplate(item) {
      if (item.source !== 'user' || !isValidEntryName(item.id)) throw new Error('Invalid template');
      ws.trashPath(join(folder, item.id));
    },
    async inspectProject(sourcePath) {
      const all = paths(ws, sourcePath);
      return { sourcePath, suggestedName: basename(sourcePath), entries: all, entryNames: {},
        coverCandidates: all.filter(p => /\.(webp|jpg|jpeg|png)$/i.test(p)) };
    },
    packages: () => [{ key: 'game-icons', name: 'Game Icons' }, ...entries(ws, packages)
      .filter(p => p.name.endsWith('.ocpack')).map(p => ({ key: p.name.slice(0, -7), name: p.name }))],
    async importResourcePackage() {
      const path = await FileDialog.openFile();
      if (!path) return;
      await importPackage(ws, path, packages);
    },
    async createProject(request) {
      const project = JSON.parse(await ws.createProject(JSON.stringify(request), home));
      return { path: normalize(project.path), entry: project.entry || undefined };
    },
  };
  async function tutorial() {
    const template = builtinTemplates().find(t => t.key === TUTORIAL_TEMPLATE_KEY)!;
    const parentPath = join(home, 'examples');
    ws.fileAction('mkdir', parentPath, '');
    const projectName = 'Tutorial';
    const path = join(parentPath, projectName);
    if (ws.fileKind(join(path, '四色数字牌.ocdocument'))) return { path, entry: '四色数字牌.ocdocument' };
    return host.createProject({ template, parentPath, projectName, resourcePackageKeys: ['game-icons'] });
  }
  return { host, tutorial };
}
