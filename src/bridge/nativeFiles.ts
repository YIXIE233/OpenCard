import { signal } from 'nsh';
import { FileDialog } from 'nsh/desktop';
import type { OcWorkspaceSession } from 'opencard-native';
import type { EditorTab } from '../features/app-state';
import type { ProjectTemplate, ProjectTemplateHost } from '../features/project-templates';
import { builtinTemplates, parseProjectTemplateManifest, TUTORIAL_TEMPLATE_KEY } from '../features/project-templates';
import { resolveEditorType } from '../features/workspace/editorResolver';
import { buildWorkspaceTreeData } from '../features/workspace/workspaceTree';
import type { WorkspaceDirectoryBatch, WorkspaceDirectoryEntry } from '../features/workspace/workspaceTree';
import {
  getPathBasename as basename, getPathDirectory as dirname, isManagedWorkspacePath, isValidEntryName,
  joinWorkspacePath as join, normalizeWorkspacePath as normalize, relativeWorkspacePath, resolveWorkspacePath,
} from '../features/workspace/workspacePaths';
import type { FileAction } from '../features/shell/ports';

export { basename, dirname, join, normalize };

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

export function explorer(ws: OcWorkspaceSession, root: () => string) {
  const expanded = new Set<string>();
  const folders = new Map<string, WorkspaceDirectoryEntry[]>();
  const tree = signal(build());
  let seq = 0;

  function build() {
    return buildWorkspaceTreeData({
      rootPath: root(), entriesByDirectory: folders, loadedDirs: new Set(folders.keys()),
      loadingDirs: new Set(), failedDirs: new Map(), hideDotFiles: false, selectedKeys: [], expandedKeys: [...expanded],
    }).data;
  }
  function load(dir: string) {
    const id = 'explorer-' + (++seq);
    const children: WorkspaceDirectoryEntry[] = [];
    try {
      for (;;) {
        const batch: WorkspaceDirectoryBatch = JSON.parse(ws.readProjectDirectory(dir, id, true));
        children.push(...batch.entries.filter(e => e.name !== '.git' && !e.isSymlink));
        if (batch.done) break;
      }
      folders.set(dir, children);
    } finally { ws.cancelProjectDirectory(id); }
  }
  function refresh() {
    folders.clear();
    if (root()) {
      load(root());
      for (const dir of expanded) if (ws.fileKind(dir) === 'directory') load(dir);
    }
    tree.set(build());
  }
  function reset(dirs: readonly string[]) {
    expanded.clear();
    for (const dir of dirs) if (relativeWorkspacePath(root(), dir)) expanded.add(dir);
    refresh();
  }
  function expand(path: string, open: boolean) {
    if (open) { expanded.add(path); load(path); }
    else expanded.delete(path);
    tree.set(build());
  }
  async function fileAction(action: FileAction, key: string, name?: string) {
    const dir = key || root();
    if (!dir || (key && !relativeWorkspacePath(root(), key))) throw new Error('Select a project folder first');
    if (action === 'reveal') return ws.revealPath(key);
    if (action === 'trash' || action === 'rename') {
      if (!key || isManagedWorkspacePath(root(), key)) throw new Error('Protected project file');
      if (action === 'trash') ws.trashPath(key);
      else if (name && isValidEntryName(name)) ws.fileAction('rename', key, name);
      refresh();
      return;
    }
    const ext = { 'new-text': '.txt', 'new-markdown': '.md', 'new-open-card': '.ocdocument',
      'new-state': '.ocstate', 'new-folder': '' }[action];
    const base = action === 'new-folder' ? 'New Folder' : 'Untitled';
    let file = join(dir, base + ext);
    for (let i = 2; ws.fileKind(file); ++i) file = join(dir, base + ' ' + i + ext);
    if (action === 'new-folder') ws.fileAction('mkdir', file, '');
    else ws.fileAction('create', file, action === 'new-open-card' ? action
      : action === 'new-state' ? JSON.stringify({ format: 'ocstate', version: 1, objects: {}, entities: {} }) + '\n' : '');
    refresh();
    if (ext) return tabFor(root(), file);
  }
  return { files: tree, refresh, expand, reset, fileAction };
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
      await ws.packInspect(path);
      ws.fileAction('copy', join(packages, basename(path)), path);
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
