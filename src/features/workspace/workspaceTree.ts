/**
 * Directory-tree projection (port of useWorkbenchFileTree's node building).
 * Pure data in, OcNodeCollection out: the controller owns loading state and
 * this module owns ordering, badges, managed-path rules and node actions.
 */
import type {
  OcNode, OcNodeAction, OcNodeCollection, OcNodeContextEntry,
} from '../../components/standard/ocNode';
import {
  compareNaturalNames, getPathBasename, isDotPath, isManagedWorkspacePath,
  joinWorkspacePath, normalizeWorkspacePath, relativeWorkspacePath, splitEntryName,
} from './workspacePaths';
import { resolveWorkspaceEntryIcon } from './editorResolver';

/** Rust project_directory page size (FINAL_ARCHITECTURE 3.8, PARITY 3.2). */
export const WORKSPACE_DIRECTORY_PAGE_SIZE = 256;

/** Child counts are capped at 100 in the Rust watcher; the badge shows 99+ above 99. */
export const WORKSPACE_CHILD_COUNT_CAP = 100;

export function formatWorkspaceChildCountBadge(count: number): string {
  return count > 99 ? '99+' : String(count);
}

export interface WorkspaceDirectoryEntry {
  name: string;
  isDirectory: boolean;
  isFile: boolean;
  isSymlink: boolean;
  visibleChildren?: number;
  hiddenChildren?: number;
}

export interface WorkspaceDirectoryBatch {
  entries: readonly WorkspaceDirectoryEntry[];
  done: boolean;
}

/** Directories first, then natural case-insensitive name order (card2 < card10). */
export function sortWorkspaceDirectoryEntries(
  entries: readonly WorkspaceDirectoryEntry[],
): WorkspaceDirectoryEntry[] {
  return [...entries].sort((left, right) => {
    if (left.isDirectory !== right.isDirectory) return left.isDirectory ? -1 : 1;
    return compareNaturalNames(left.name, right.name);
  });
}

export interface WorkspaceTreeLabels {
  rename: string;
  reveal: string;
  openExternal: string;
  delete: string;
  confirmDeleteFile: (name: string) => string;
  confirmDeleteSelected: (count: number) => string;
}

export const defaultWorkspaceTreeLabels: WorkspaceTreeLabels = {
  rename: 'Rename',
  reveal: 'Reveal in Explorer',
  openExternal: 'Open with Default App',
  delete: 'Delete',
  confirmDeleteFile: name => 'Move ' + name + ' to Trash?',
  confirmDeleteSelected: count => 'Move ' + count + ' items to Trash?',
};

export interface WorkspaceTreeEntryView {
  path: string;
  name: string;
  isDirectory: boolean;
  managed: boolean;
  childCount?: number;
}

export interface WorkspaceTreeBuildInput {
  rootPath: string;
  entriesByDirectory: ReadonlyMap<string, readonly WorkspaceDirectoryEntry[]>;
  loadedDirs: ReadonlySet<string>;
  loadingDirs: ReadonlySet<string>;
  failedDirs: ReadonlyMap<string, string>;
  hideDotFiles: boolean;
  /** Omit when the consuming shell owns the live selection and builds row commands lazily. */
  selectedKeys?: readonly string[];
  expandedKeys?: readonly string[];
  labels?: WorkspaceTreeLabels;
}

export interface WorkspaceTreeBuildResult {
  data: OcNodeCollection;
  byPath: ReadonlyMap<string, WorkspaceTreeEntryView>;
  rootKeys: readonly string[];
}

export const WORKSPACE_ENTRY_RENAME = 'project-entry-rename';
export const WORKSPACE_ENTRY_REVEAL = 'project-entry-reveal';
export const WORKSPACE_ENTRY_OPEN_EXTERNAL = 'project-entry-open-external';
export const WORKSPACE_ENTRY_DELETE = 'project-entry-delete';
export const WORKSPACE_ENTRY_CONFIRM_DELETE = 'project-entry-confirm-delete';
export const WORKSPACE_ENTRY_COPY_RELATIVE = 'project-entry-copy-relative-path';
export const WORKSPACE_ENTRY_COPY_ABSOLUTE = 'project-entry-copy-absolute-path';

export function workspaceEntryActions(name: string, count: number, labels: Omit<WorkspaceTreeLabels, 'openExternal'>) {
  const rename: OcNodeAction = {
    key: WORKSPACE_ENTRY_RENAME, icon: 'mdiPencilOutline', title: labels.rename, disabled: count > 1,
  };
  const reveal: OcNodeAction = {
    key: WORKSPACE_ENTRY_REVEAL, icon: 'mdiFolderOpenOutline', title: labels.reveal,
  };
  const divider: OcNodeContextEntry = { type: 'divider', key: 'project-entry-delete-divider' };
  const trash: OcNodeAction = {
    key: WORKSPACE_ENTRY_DELETE, icon: 'mdiTrashCanOutline', title: labels.delete,
    children: [{
      key: WORKSPACE_ENTRY_CONFIRM_DELETE, icon: 'mdiTrashCanOutline', iconTone: 'danger',
      title: count > 1 ? labels.confirmDeleteSelected(count) : labels.confirmDeleteFile(name),
    }],
  };
  return { rename, reveal, divider, trash };
}

export function buildWorkspaceTreeData(input: WorkspaceTreeBuildInput): WorkspaceTreeBuildResult {
  const root = normalizeWorkspacePath(input.rootPath);
  const labels = input.labels ?? defaultWorkspaceTreeLabels;
  const expanded = new Set(input.expandedKeys ?? []);
  const selected = input.selectedKeys;
  const items = new Map<string, OcNode>();
  const children = new Map<string, readonly string[]>();
  const byPath = new Map<string, WorkspaceTreeEntryView>();

  const buildLevel = (directory: string): string[] => {
    const entries = input.entriesByDirectory.get(directory) ?? [];
    const keys: string[] = [];
    for (const entry of sortWorkspaceDirectoryEntries(entries)) {
      const path = joinWorkspacePath(directory, entry.name);
      const relative = relativeWorkspacePath(root, path) ?? entry.name;
      const isInternalTree = relative === '.opencard' || relative.startsWith('.opencard/');
      if (input.hideDotFiles && isDotPath(relative) && !isInternalTree) continue;
      const managed = isManagedWorkspacePath(root, path);
      const loaded = input.loadedDirs.has(path);
      const counted = entry.isDirectory && !loaded
        ? (entry.visibleChildren ?? 0) + (input.hideDotFiles ? 0 : (entry.hiddenChildren ?? 0))
        : undefined;
      const expandable = entry.isDirectory
        && (loaded
          ? (input.entriesByDirectory.get(path)?.length ?? 0) > 0
          : (counted ?? 1) > 0);
      const icon = resolveWorkspaceEntryIcon(path, entry.isDirectory, expanded.has(path), root);
      const node: OcNode = {
        label: entry.name,
        visual: { type: 'icon', icon: icon.icon, iconTone: icon.tone },
        loading: input.loadingDirs.has(path),
        disabledReason: input.failedDirs.get(path),
        renamable: !managed,
        renameSelection: entry.isDirectory
          ? undefined
          : { start: 0, end: splitEntryName(entry.name).stem.length },
        draggable: !managed,
        expandable,
        childCount: counted,
      };
      if (selected) {
        const count = selected.includes(path) ? selected.length : 1;
        const { rename, reveal, divider, trash } = workspaceEntryActions(entry.name, count, labels);
        const openExternal: OcNodeAction = {
          key: WORKSPACE_ENTRY_OPEN_EXTERNAL, icon: 'mdiOpenInNew', title: labels.openExternal,
        };
        node.tail = managed ? [] : [rename, trash];
        node.contextActions = managed ? [reveal, openExternal] : [rename, reveal, openExternal, divider, trash];
      }
      items.set(path, node);
      byPath.set(path, {
        path, name: entry.name, isDirectory: entry.isDirectory, managed, childCount: counted,
      });
      keys.push(path);
      if (entry.isDirectory && loaded) children.set(path, buildLevel(path));
    }
    return keys;
  };

  const rootKeys = buildLevel(root);
  return { data: { rootKeys, items, children }, byPath, rootKeys };
}

export function workspaceEntryName(path: string): string {
  return getPathBasename(path);
}
