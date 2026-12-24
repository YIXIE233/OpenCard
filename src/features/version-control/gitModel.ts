import { getLocale, t } from '../../foundation/i18n';
import { normalizeNodeTail } from '../../components/standard/ocNode';
import type { OcNode, OcNodeBadge, OcNodeCollection } from '../../components/standard/ocNode';
import type { CommitSummary, GitStatusEntry, GitWorkbenchPorts } from './gitPorts';

export const label = (zh: string, en: string) => getLocale() === 'zh-CN' ? zh : en;

function statusBadge(entry: GitStatusEntry): OcNodeBadge {
  if (entry.indexDeleted || entry.worktreeDeleted) {
    return { type: 'badge', label: label('删除', 'Deleted'), icon: 'mdiMinus', tone: 'danger' };
  }
  if (entry.indexNew || entry.worktreeNew) {
    return { type: 'badge', label: label('新增', 'Added'), icon: 'mdiPlus', tone: 'success' };
  }
  return { type: 'badge', label: label('修改', 'Modified'), icon: 'mdiCircleMedium', tone: 'warning' };
}

// Each relative path occurs once, even if the index and working tree both changed.
export function changeTree(entries: readonly GitStatusEntry[], entryIcon?: GitWorkbenchPorts['entryIcon']) {
  const rootKeys: string[] = [];
  const children = new Map<string, string[]>();
  const leaves = new Map<string, GitStatusEntry>();
  const names = new Map<string, string[]>();
  for (const entry of entries) {
    const { path } = entry;
    if (entry.ignored || !path || leaves.has(path)) continue;
    if (!(entry.indexNew || entry.indexModified || entry.indexDeleted || entry.worktreeNew || entry.worktreeModified
      || entry.worktreeDeleted || entry.conflicted)) continue;
    leaves.set(path, entry);
    const parts = path.replace(/\/+$/, '').split('/');
    const at = parts.slice(0, -1).findIndex(part => part.startsWith('.'));
    names.set(path, parts.slice(at + 1));
    if (at < 0) rootKeys.push(path);
    else {
      const folder = 'folder:' + parts[at];
      if (!children.has(folder)) { children.set(folder, []); rootKeys.push(folder); }
      children.get(folder)!.push(path);
    }
  }
  // Only disambiguate colliding basenames, using the shortest unique suffix within each group.
  const items = new Map<string, OcNode>();
  function rows(paths: readonly string[]) {
    const counts = new Map<string, number>();
    for (const path of paths) {
      const parts = names.get(path)!;
      for (let i = 0; i < parts.length; i++) {
        const suffix = parts.slice(i).join('/');
        counts.set(suffix, (counts.get(suffix) ?? 0) + 1);
      }
    }
    for (const path of paths) {
      const parts = names.get(path)!;
      let i = parts.length - 1;
      while (i > 0 && counts.get(parts.slice(i).join('/'))! > 1) i--;
      const icon = entryIcon?.(path, path.endsWith('/'));
      items.set(path, { label: parts.slice(i).join('/'), searchText: path, tail: statusBadge(leaves.get(path)!),
        visual: icon && { type: 'icon', icon: icon.icon, iconTone: icon.tone } });
    }
  }
  rows(rootKeys.filter(key => leaves.has(key)));
  for (const [key, paths] of children) {
    items.set(key, { label: key.slice('folder:'.length), visual: { type: 'icon', icon: 'mdiFolderOpen' } });
    rows(paths);
  }
  const data: OcNodeCollection = { rootKeys, items, children };
  const pathsUnder = (key: string) => children.get(key) ?? (leaves.has(key) ? [key] : []);
  return { leaves, data, folders: [...children.keys()], pathsUnder, paths: rootKeys.flatMap(pathsUnder) };
}

export function checkedTree(tree: ReturnType<typeof changeTree>, unchecked: ReadonlySet<string>): OcNodeCollection {
  const items = new Map<string, OcNode>();
  for (const [key, node] of tree.data.items) {
    const paths = tree.pathsUnder(key);
    const checked = paths.every(path => !unchecked.has(path));
    const action = checked ? { key: 'changes.deselect', title: t('versionControl.changesDeselect'), icon: 'mdiCheckboxMarkedOutline' }
      : { key: 'changes.select', title: t('versionControl.changesSelect'), icon: 'mdiCheckboxBlankOutline' };
    const tail = [...normalizeNodeTail(node.tail), action];
    const contextActions = paths.some(path => !tree.leaves.get(path)?.conflicted)
      ? [{ key: 'changes.discard', title: t('versionControl.changesDiscard'), icon: 'mdiUndoVariant', iconTone: 'danger' as const }] : [];
    items.set(key, { ...node, tail, contextActions });
  }
  return { ...tree.data, items };
}

// Keep column numbers stable across rows. A merged parent may already have an
// incoming lane; link to it instead of allocating another copy of that parent.
export function timeline(commits: readonly CommitSummary[]) {
  const lanes: (string | null)[] = [];
  const allocate = (id: string) => {
    let lane = lanes.indexOf(id);
    if (lane === -1) {
      lane = lanes.indexOf(null);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = id;
    }
    return lane;
  };
  return commits.map(commit => {
    const before = lanes.flatMap((id, index) => id ? [index] : []);
    const lane = allocate(commit.id);
    lanes[lane] = null;
    const parents = commit.parentIds.map((id, index) => {
      if (index === 0 && !lanes.includes(id)) lanes[lane] = id;
      return allocate(id);
    });
    const pass = before.filter(index => index !== lane);
    return { commit, lane, incoming: before.includes(lane), pass, parents, width: lanes.length };
  });
}
