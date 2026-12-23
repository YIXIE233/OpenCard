import { getLocale } from '../../foundation/i18n';
import type { OcNode, OcNodeCollection } from '../../components/standard/ocNode';
import type { CommitSummary, GitStatusEntry } from './gitPorts';

export const label = (zh: string, en: string) => getLocale() === 'zh-CN' ? zh : en;
export type Group = 'conflicts' | 'staged' | 'unstaged' | 'untracked';
export interface Change { group: Group; path: string; code: string }

export function changeTree(entries: readonly GitStatusEntry[]) {
  const groups: Record<Group, Change[]> = { conflicts: [], staged: [], unstaged: [], untracked: [] };
  for (const file of entries) {
    if (file.ignored || !file.path.split('/').some(Boolean)) continue;
    const path = file.path;
    if (file.conflicted) {
      groups.conflicts.push({ group: 'conflicts', path, code: '!' });
      continue;
    }
    if (file.indexNew || file.indexModified || file.indexDeleted) {
      groups.staged.push({ group: 'staged', path, code: file.indexNew ? 'A' : file.indexDeleted ? 'D' : 'M' });
    }
    if (file.worktreeNew) groups.untracked.push({ group: 'untracked', path, code: 'U' });
    if (file.worktreeModified || file.worktreeDeleted) {
      groups.unstaged.push({ group: 'unstaged', path, code: file.worktreeDeleted ? 'D' : 'M' });
    }
  }
  const rootKeys: string[] = [];
  const children = new Map<string, string[]>();
  const items = new Map<string, OcNode>();
  const leaves = new Map<string, Change>();
  const titles = {
    conflicts: label('冲突', 'Conflicts'), staged: label('已暂存', 'Staged'),
    unstaged: label('未暂存', 'Unstaged'), untracked: label('未跟踪', 'Untracked'),
  };
  for (const group of Object.keys(groups) as Group[]) {
    const changes = groups[group];
    if (!changes.length) continue;
    rootKeys.push(group);
    items.set(group, { label: titles[group], tone: group === 'conflicts' ? 'danger' : 'accent',
      visual: { type: 'icon', icon: 'mdiChevronRight', iconTone: 'muted' } });
    children.set(group, []);
    for (const change of changes) {
      let parent: string = group;
      // libgit2 reports an untracked directory as a single entry with a trailing slash.
      const parts = change.path.split('/').filter(Boolean);
      parts.forEach((part, index) => {
        const key = parent + '/' + part;
        if (!items.has(key)) {
          children.get(parent)!.push(key);
          if (index < parts.length - 1) {
            items.set(key, { label: part, visual: { type: 'icon', icon: 'mdiFolder', iconTone: 'folder' } });
            children.set(key, []);
          } else {
            leaves.set(key, change);
            const tone = change.code === '!' || change.code === 'D' ? 'danger' : change.code === 'M' ? 'warning'
              : change.code === 'A' ? 'success' : 'accent';
            items.set(key, { label: part + (change.path.endsWith('/') ? '/' : ''), searchText: change.path,
              badge: { text: change.code, tone } });
          }
        }
        parent = key;
      });
    }
  }
  const data: OcNodeCollection = { rootKeys, items, children };
  return { groups, leaves, data, folders: [...children.keys()] };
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
