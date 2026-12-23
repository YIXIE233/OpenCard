import { computed, signal } from 'nsh';
import type {
  Branch, ChangedFile, CommitSummary, Conflict, GitCommand, GitIdentity, GitRequest, GitStatus,
  GitWorkbenchPorts, Remote, Stash, Tag,
} from './gitPorts';
import { changeTree, label } from './gitModel';
import type { Change } from './gitModel';
import { openLocalDiff, openRevisionDiff } from './revisionDiff';

export type Panel = 'branches' | 'tags' | 'stashes' | 'remotes' | 'identity';
export type GitView = 'changes' | 'history';

export function createGitWorkbench(ports: GitWorkbenchPorts) {
  const busy = signal(false);
  const error = signal('');
  const notice = signal('');
  const status = signal<GitStatus | null>(null);
  const repository = () => status()?.repository;
  const tree = computed(() => changeTree(status()?.entries ?? []));
  const conflicts = signal<readonly Conflict[]>([]);
  const commits = signal<readonly CommitSummary[]>([]);
  const selected = signal<CommitSummary | null>(null);
  const branches = signal<readonly Branch[]>([]);
  const tags = signal<readonly Tag[]>([]);
  const stashes = signal<readonly Stash[]>([]);
  const remotes = signal<readonly Remote[]>([]);
  const identity = signal<GitIdentity>({ name: '', email: '' });
  const view = signal<GitView>('changes');
  const panel = signal<Panel | null>(null);
  const historyPath = signal('');
  const limit = signal(50);
  const message = signal('');
  const amend = signal(false);
  const blocked = () => !!repository()?.hasConflicts || tree().groups.conflicts.length > 0;
  const operation = () => repository()?.state.toLowerCase() ?? 'none';
  const rebasing = () => operation().startsWith('rebase');
  const canCommit = () => {
    if (busy() || !repository()?.initialized || blocked()) return false;
    if (amend()) return !!repository()?.head && operation() === 'clean';
    return !!message().trim() && (operation() === 'clean' ? tree().groups.staged.length > 0
      : ['merge', 'cherrypick', 'revert'].includes(operation()));
  };

  let active = false;
  let pendingRefresh = false;
  let disposed = false;
  async function run(work: () => Promise<void>) {
    if (active || disposed) return;
    active = true;
    busy.set(true);
    error.set('');
    notice.set('');
    try {
      await work();
    } catch (cause) {
      error.set(cause instanceof Error ? cause.message : String(cause));
    } finally {
      busy.set(false);
      active = false;
      if (pendingRefresh && !disposed) {
        pendingRefresh = false;
        void refresh();
      }
    }
  }

  async function readHistory(path: string, count: number) {
    const rows = !repository()?.head ? [] : path
      ? await ports.invoke('git_file_history', { path, limit: count })
      : await ports.invoke('git_history', { limit: count });
    historyPath.set(path);
    limit.set(count);
    commits.set(rows);
    selected.set(null);
    view.set('history');
  }
  async function readPanel(next: Panel) {
    switch (next) {
      case 'branches': branches.set(await ports.invoke('git_branches', undefined)); break;
      case 'tags': tags.set(await ports.invoke('git_tags', undefined)); break;
      case 'stashes': stashes.set(await ports.invoke('git_stashes', undefined)); break;
      case 'remotes': remotes.set(await ports.invoke('git_remotes', undefined)); break;
      case 'identity': {
        const entries = await ports.invoke('git_read_config', undefined);
        const value = (key: string) => entries.find(entry => entry.key === key)?.value ?? '';
        identity.set({ name: value('user.name'), email: value('user.email') });
        break;
      }
    }
  }
  async function load() {
    const repo = await ports.invoke('git_inspect', undefined);
    if (!repo.initialized) {
      status.set({ repository: repo, entries: [] });
      view.set('changes');
      panel.set(null);
      conflicts.set([]);
      return;
    }
    const current = await ports.invoke('git_status', undefined);
    status.set(current);
    if (current.repository.state !== 'clean' || !current.repository.head) amend.set(false);
    const conflict = current.repository.hasConflicts || current.entries.some(entry => entry.conflicted);
    if (conflict || current.repository.state !== 'clean') view.set('changes');
    conflicts.set(conflict ? await ports.invoke('git_conflicts', undefined) : []);
    if (view() === 'history') await readHistory(historyPath(), limit());
    const currentPanel = panel();
    if (currentPanel) await readPanel(currentPanel);
  }
  const refresh = () => {
    if (active) { pendingRefresh = true; return; }
    return run(load);
  };
  const start = () => {
    const unsubscribe = ports.subscribe?.(refresh);
    void refresh();
    return () => { disposed = true; unsubscribe?.(); };
  };
  function mutate<K extends GitCommand>(command: K, request: GitRequest<K>, confirmSubject?: string) {
    return run(async () => {
      if (confirmSubject !== undefined && !await ports.confirm(command, confirmSubject)) return;
      const result = await ports.invoke(command, request);
      if (result && typeof result === 'object' && 'outcome' in result) notice.set(String(result.outcome));
      await load();
    });
  }
  const commit = () => {
    if (!canCommit()) return;
    const editing = amend();
    const draft = message();
    return run(async () => {
      if (editing && !await ports.confirm('git_amend', repository()?.head ?? 'HEAD')) return;
      const result = await ports.invoke(editing ? 'git_amend' : 'git_commit', { message: draft.trim() });
      if (message() === draft) message.set('');
      amend.set(false);
      notice.set(result.shortId + '  ' + result.summary);
      await load();
    });
  };
  const openPanel = (next: Panel) => run(async () => {
    await readPanel(next);
    panel.set(next);
  });
  const saveIdentity = (value: GitIdentity) => run(async () => {
    if (!value.name.trim() || !value.email.trim()) throw new Error(label('请填写姓名和邮箱', 'Name and email required'));
    await ports.invoke('git_write_config', { key: 'user.name', value: value.name.trim() });
    await ports.invoke('git_write_config', { key: 'user.email', value: value.email.trim() });
    identity.set(value);
    panel.set(null);
  });
  const history = (path = '', count = 50) => run(() => readHistory(path, Math.min(1000, count)));
  const showCommit = (row: CommitSummary) => run(async () => {
    const detail = await ports.invoke('git_commit_summary', { revision: row.id });
    let changedFiles = row.changedFiles;
    // The host returns summaries without changedFiles for per-path history.
    const path = historyPath();
    if (path && !changedFiles.length) {
      const from = detail.parentIds[0];
      const files = from ? (await ports.invoke('git_diff', { from, to: 'commit', toCommit: row.id, path })).files : [];
      const code = files[0]?.status;
      changedFiles = [{ path, status: !from || code === 'added' ? 'added' : code === 'deleted' ? 'deleted' : 'modified' }];
    }
    selected.set({ ...detail, changedFiles });
  });
  const diff = (row: CommitSummary, file: ChangedFile) => run(() => openRevisionDiff(ports, row, file));
  const openChange = (change: Change) => run(async () => {
    if (change.group === 'conflicts') {
      const match = conflicts().find(c => [c.ours.path, c.theirs.path, c.ancestor.path].includes(change.path));
      ports.openConflict(change.path, match);
    } else {
      await openLocalDiff(ports, change.path, change.group === 'staged', repository()?.head ?? null);
    }
  });
  return {
    start, refresh, busy, error, notice, status, repository, tree, conflicts, commits, selected,
    branches, tags, stashes, remotes, identity, view, panel, historyPath, limit, message, amend,
    blocked, operation, rebasing, canCommit, mutate, commit, openPanel, saveIdentity, history, showCommit, diff, openChange,
  };
}

export type GitController = ReturnType<typeof createGitWorkbench>;
