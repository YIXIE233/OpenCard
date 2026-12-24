import { computed, signal } from 'nsh';
import type {
  Branch, ChangedFile, CommitSummary, GitCommand, GitIdentity, GitRequest, GitStatus,
  GitWorkbenchPorts, Remote, Stash, Tag,
} from './gitPorts';
import { changeTree, checkedTree, label } from './gitModel';
import { openLocalDiff, openRevisionDiff } from './revisionDiff';

export type Panel = 'branches' | 'tags' | 'stashes' | 'remotes' | 'identity';

export function createGitWorkbench(ports: GitWorkbenchPorts) {
  const busy = signal(false);
  const error = signal('');
  const notice = signal('');
  const status = signal<GitStatus | null>(null);
  const repository = () => status()?.repository;
  const tree = computed(() => changeTree(status()?.entries ?? [], ports.entryIcon));
  const unchecked = signal(new Set<string>());
  const collapsed = signal(new Set<string>());
  const changes = computed(() => checkedTree(tree(), unchecked()));
  const expanded = computed(() => tree().folders.filter(key => !collapsed().has(key)));
  const checked = computed(() => tree().paths.filter(path => !unchecked().has(path)));
  const commits = signal<readonly CommitSummary[]>([]);
  const selected = signal<CommitSummary | null>(null);
  const branches = signal<readonly Branch[]>([]);
  const tags = signal<readonly Tag[]>([]);
  const stashes = signal<readonly Stash[]>([]);
  const remotes = signal<readonly Remote[]>([]);
  const identity = signal<GitIdentity>({ name: '', email: '' });
  const panel = signal<Panel | null>(null);
  const limit = signal(50);
  const message = signal('');
  const description = signal('');
  const blocked = () => !!repository()?.hasConflicts || !!status()?.entries.some(entry => entry.conflicted);
  const operation = () => repository()?.state.toLowerCase() ?? 'none';
  const rebasing = () => operation().startsWith('rebase');
  const canCommit = () => {
    if (busy() || !repository()?.initialized || blocked()) return false;
    return !!message().trim() && (operation() === 'clean' ? checked().length > 0
      : ['merge', 'cherrypick', 'revert'].includes(operation()));
  };

  let active = false;
  let pendingRefresh = false;
  let disposed = false;
  let attached = false;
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

  async function readHistory(count: number) {
    const rows = !repository()?.head ? [] : await ports.invoke('git_history', { limit: count });
    limit.set(count);
    commits.set(rows);
    selected.set(null);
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
    if (disposed) return;
    if (!repo.initialized) {
      status.set({ repository: repo, entries: [] });
      panel.set(null);
      commits.set([]);
      selected.set(null);
      return;
    }
    const current = await ports.invoke('git_status', undefined);
    if (disposed) return;
    status.set(current);
    if (!attached) return;
    await readHistory(limit());
    const currentPanel = panel();
    if (currentPanel) await readPanel(currentPanel);
  }
  const refresh = () => {
    if (active) { pendingRefresh = true; return; }
    return run(load);
  };
  // A sidebar mount borrows the project's controller. Hiding it does not reset the checked paths.
  const attach = () => {
    attached = true;
    void refresh();
    return () => { attached = false; ++activation; };
  };
  function mutate<K extends GitCommand>(command: K, request: GitRequest<K>, confirmSubject?: string) {
    return run(async () => {
      if (confirmSubject !== undefined && !await ports.confirm(command, confirmSubject)) return;
      const result = await ports.invoke(command, request);
      if (result && typeof result === 'object' && 'outcome' in result) notice.set(String(result.outcome));
      await load();
    });
  }
  const commit = async () => {
    if (!canCommit()) return false;
    const draft = message();
    const details = description().trim();
    const paths = checked();
    let committed = false;
    await run(async () => {
      // Normal checkpoints only touch the index here, never when checking a row.
      if (operation() === 'clean') {
        await ports.invoke('git_unstage_all', undefined);
        await ports.invoke('git_stage', { paths });
      }
      const result = await ports.invoke('git_commit', { message: draft.trim() + (details ? '\n\n' + details : '') });
      committed = true;
      if (message() === draft) message.set('');
      description.set('');
      notice.set(result.shortId + '  ' + result.summary);
      await load();
    });
    return committed;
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
  const history = (count: number) => run(() => readHistory(Math.min(1000, count)));
  const showCommit = (row: CommitSummary) => run(async () => {
    const detail = await ports.invoke('git_commit_summary', { revision: row.id });
    selected.set({ ...detail, changedFiles: row.changedFiles });
  });
  const diff = (row: CommitSummary, file: ChangedFile) => run(() => openRevisionDiff(ports, row, file));
  const expand = (key: string, open: boolean) => {
    const next = new Set(collapsed());
    if (open) next.delete(key); else next.add(key);
    collapsed.set(next);
  };
  const changeAction = (key: string, action: string) => {
    const paths = tree().pathsUnder(key);
    if (action === 'changes.select' || action === 'changes.deselect') {
      const next = new Set(unchecked());
      for (const path of paths) {
        if (action === 'changes.select') next.delete(path); else next.add(path);
      }
      unchecked.set(next);
    } else if (action === 'changes.discard') {
      const tracked: string[] = [], added: string[] = [];
      for (const path of paths) {
        const entry = tree().leaves.get(path);
        if (!entry || entry.conflicted) continue;
        if (entry.indexNew || entry.worktreeNew) added.push(path.replace(/\/+$/, ''));
        else tracked.push(path);
      }
      if (!tracked.length && !added.length) return;
      return run(async () => {
        if (!await ports.confirm('git_discard', paths.join('\n')) || disposed) return;
        if (tracked.length) await ports.invoke('git_discard', { paths: tracked });
        if (added.length) {
          await ports.invoke('git_unstage', { paths: added });
          for (const path of added) ports.trash(path);
        }
        await load();
      });
    }
  };
  // A second click must be able to supersede a pending history read, even on the same file.
  let activation = 0;
  async function openChange(key: string) {
    if (disposed) return;
    if (tree().data.children.has(key)) return expand(key, collapsed().has(key));
    const entry = tree().leaves.get(key);
    if (!entry || key.endsWith('/') || entry.indexDeleted || entry.worktreeDeleted) return;
    const token = ++activation;
    const valid = () => !disposed && token === activation;
    try {
      await openLocalDiff(ports, key, valid);
    } catch (cause) {
      if (valid()) error.set(cause instanceof Error ? cause.message : String(cause));
    }
  }
  return {
    attach, refresh, dispose() { disposed = true; }, editIgnore: ports.editIgnore,
    busy, error, notice, status, repository, commits, selected,
    branches, tags, stashes, remotes, identity, panel, limit, message, description,
    changes, checked, expanded, expand, changeAction,
    blocked, operation, rebasing, canCommit, mutate, commit, openPanel, saveIdentity, history, showCommit, diff, openChange,
  };
}

export type GitController = ReturnType<typeof createGitWorkbench>;
