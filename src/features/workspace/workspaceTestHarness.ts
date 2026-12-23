/**
 * In-memory WorkspaceExplorerPorts for headless tests. Implements the same
 * contract as the Rust host: 256-entry pages keyed by requestId cursor,
 * child counts capped at 100, trash/reveal/open recorded for assertions.
 */
import type { WorkspaceDirectoryEntry } from './workspaceTree';
import type { WorkspaceEntryInfo, WorkspaceExplorerPorts } from './workspaceController';
import {
  getPathBasename, getPathDirectory, joinWorkspacePath, normalizeWorkspacePath,
} from './workspacePaths';

export const FAKE_WORKSPACE_ROOT = 'D:/Project';
const INCOMING = 'D:/Incoming';
export const FAKE_PAGE_SIZE = 256;

export interface FakeWorkspaceSnapshot {
  files: string[];
  dirs: string[];
  trashed: string[];
  revealed: string[];
  openedWithDefault: string[];
  pageSizes: number[];
}

export interface FakeWorkspacePortsHandle {
  ports: WorkspaceExplorerPorts;
  files: Set<string>;
  dirs: Set<string>;
  symlinks: Set<string>;
  contents: Map<string, string>;
  trashed: string[];
  revealed: string[];
  openedWithDefault: string[];
  pageSizes: number[];
  snapshot(): FakeWorkspaceSnapshot;
}

const norm = (p: string): string => normalizeWorkspacePath(p);

function seedInto(files: Set<string>, dirs: Set<string>, symlinks: Set<string>): void {
  const root = FAKE_WORKSPACE_ROOT;
  const addDir = (p: string): void => { dirs.add(norm(p)); };
  const addFile = (p: string): void => { files.add(norm(p)); };
  [root, root + '/cards', root + '/Alpha', root + '/many', root + '/empty',
    root + '/.opencard', root + '/.opencard/packages', root + '/.opencard/fonts',
    root + '/cards/nested', INCOMING, INCOMING + '/sub',
  ].forEach(addDir);
  addFile(root + '/cards/card2.ocdocument');
  addFile(root + '/cards/card10.ocdocument');
  addFile(root + '/cards/alpha.txt');
  addFile(root + '/cards/nested/.hidden.txt');
  addFile(root + '/cards/nested/leaf.md');
  addFile(root + '/.opencard/project.json');
  addFile(root + '/.opencard/fonts/fonts.json');
  addFile(root + '/.opencard/packages/theme.ocpack');
  for (let i = 0; i < 300; i++) addFile(root + '/many/item-' + i + '.txt');
  addFile(INCOMING + '/incoming.ocdocument');
  addFile(INCOMING + '/incoming.txt');
  addFile(INCOMING + '/sub/deep.txt');
  symlinks.add(norm(INCOMING + '/link.txt'));
  symlinks.add(norm(root + '/cards/linkdir'));
}

export function createFakeWorkspacePorts(): FakeWorkspacePortsHandle {
  const files = new Set<string>();
  const dirs = new Set<string>();
  const symlinks = new Set<string>();
  const contents = new Map<string, string>();
  const trashed: string[] = [];
  const revealed: string[] = [];
  const openedWithDefault: string[] = [];
  const pageSizes: number[] = [];
  const cursors = new Map<string, { directory: string; offset: number }>();
  seedInto(files, dirs, symlinks);

  const childNames = (directory: string): string[] => {
    const dir = norm(directory);
    const names = new Set<string>();
    for (const all of [files, dirs, symlinks]) {
      for (const p of all) {
        if (p !== dir && getPathDirectory(p) === dir) names.add(getPathBasename(p));
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  };

  const entryFor = (directory: string, name: string, countChildren: boolean): WorkspaceDirectoryEntry => {
    const path = joinWorkspacePath(directory, name);
    const entry: WorkspaceDirectoryEntry = {
      name,
      isDirectory: dirs.has(path),
      isFile: files.has(path),
      isSymlink: symlinks.has(path),
    };
    if (countChildren && entry.isDirectory) {
      let visible = 0;
      let hidden = 0;
      for (const child of childNames(path)) {
        if (child.startsWith('.')) hidden += 1; else visible += 1;
        if (visible + hidden >= 100) break;
      }
      entry.visibleChildren = visible;
      entry.hiddenChildren = hidden;
    }
    return entry;
  };

  const moveSubtree = (set: Set<string>, oldPath: string, newPath: string): void => {
    const moves: string[] = [];
    for (const p of set) {
      if (p === oldPath || p.startsWith(oldPath + '/')) moves.push(p);
    }
    for (const p of moves) {
      set.delete(p);
      set.add(newPath + p.slice(oldPath.length));
    }
  };

  const removeSubtree = (set: Set<string>, target: string): void => {
    for (const p of [...set]) {
      if (p === target || p.startsWith(target + '/')) set.delete(p);
    }
  };

  const ports: WorkspaceExplorerPorts = {
    readDirectoryPage: async (path, requestId, countChildren) => {
      const dir = norm(path);
      let cursor = cursors.get(requestId);
      if (!cursor || cursor.directory !== dir) {
        cursor = { directory: dir, offset: 0 };
        cursors.set(requestId, cursor);
      }
      const names = childNames(dir);
      const pageNames = names.slice(cursor.offset, cursor.offset + FAKE_PAGE_SIZE);
      pageSizes.push(pageNames.length);
      const done = cursor.offset + pageNames.length >= names.length;
      if (done) cursors.delete(requestId);
      else cursor.offset += FAKE_PAGE_SIZE;
      return {
        entries: pageNames.map(name => entryFor(dir, name, countChildren)),
        done,
      };
    },
    cancelDirectoryPage: requestId => { cursors.delete(requestId); },
    fileExists: async path => {
      const p = norm(path);
      return files.has(p) || dirs.has(p) || symlinks.has(p);
    },
    getEntryInfo: async (path): Promise<WorkspaceEntryInfo> => {
      const p = norm(path);
      if (symlinks.has(p)) return { isDirectory: false, isFile: false, isSymlink: true };
      if (dirs.has(p)) return { isDirectory: true, isFile: false, isSymlink: false };
      if (files.has(p)) return { isDirectory: false, isFile: true, isSymlink: false };
      throw new Error('No such entry: ' + p);
    },
    createDirectory: async path => { dirs.add(norm(path)); },
    writeTextFile: async (path, content) => {
      const p = norm(path);
      files.add(p);
      contents.set(p, content);
    },
    rename: async (oldPath, newPath) => {
      const from = norm(oldPath);
      const to = norm(newPath);
      moveSubtree(files, from, to);
      moveSubtree(dirs, from, to);
      moveSubtree(symlinks, from, to);
      for (const [p, c] of [...contents]) {
        if (p === from || p.startsWith(from + '/')) {
          contents.delete(p);
          contents.set(to + p.slice(from.length), c);
        }
      }
    },
    trashPath: async path => {
      const p = norm(path);
      trashed.push(p);
      removeSubtree(files, p);
      removeSubtree(dirs, p);
      removeSubtree(symlinks, p);
    },
    revealPath: async path => { revealed.push(norm(path)); },
    openPath: async path => { openedWithDefault.push(norm(path)); },
    copyFile: async (sourcePath, targetPath) => {
      const from = norm(sourcePath);
      const to = norm(targetPath);
      if (!files.has(from)) throw new Error('No such file: ' + from);
      files.add(to);
      contents.set(to, contents.get(from) ?? '');
    },
  };

  return {
    ports, files, dirs, symlinks, contents, trashed, revealed, openedWithDefault, pageSizes,
    snapshot: () => ({
      files: [...files].sort(),
      dirs: [...dirs].sort(),
      trashed: [...trashed],
      revealed: [...revealed],
      openedWithDefault: [...openedWithDefault],
      pageSizes: [...pageSizes],
    }),
  };
}
