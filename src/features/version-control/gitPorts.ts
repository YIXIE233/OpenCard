import type { IconTone } from '../../components/base/OcIcon';

export interface RepositorySummary {
  initialized: boolean;
  projectRoot: string;
  head: string | null;
  currentBranch: string | null;
  state: string;
  hasConflicts: boolean;
  hasChanges: boolean;
}

export interface GitStatusEntry {
  path: string;
  indexNew: boolean;
  indexModified: boolean;
  indexDeleted: boolean;
  worktreeNew: boolean;
  worktreeModified: boolean;
  worktreeDeleted: boolean;
  conflicted: boolean;
  ignored: boolean;
}

export interface GitStatus { repository: RepositorySummary; entries: readonly GitStatusEntry[] }
export interface ChangedFile { path: string; status: 'added' | 'modified' | 'deleted' }
export interface CommitSummary {
  id: string;
  shortId: string;
  summary: string;
  message: string;
  authorName: string;
  authorEmail: string;
  authoredAtSeconds: number;
  parentIds: readonly string[];
  changedFiles: readonly ChangedFile[];
}

export interface Branch { name: string; target: string | null; local: boolean; current: boolean }
export interface Tag { name: string; target: string }
export interface Stash { index: number; message: string; id: string }
export interface Remote { name: string; url: string | null; pushUrl: string | null }
export interface GitIdentity { name: string; email: string }
export interface ConfigEntry { key: string; value: string }
export interface ConflictSide { path: string | null; id: string | null }
export interface Conflict { ancestor: ConflictSide; ours: ConflictSide; theirs: ConflictSide }
export interface Operation { repository: RepositorySummary; operation: string; conflicts: readonly string[] }
export interface Transfer extends Operation { outcome: string }
export interface Revision { revision: string }
export interface RevisionPath extends Revision { path: string }
export interface Snapshot extends Revision { rootPath: string }
export interface RevisionFile { path: string; binary: boolean; content: string }
export interface PatchSummary { oldPath: string | null; newPath: string | null; status: string; binary: boolean }
export interface Diff { files: readonly PatchSummary[]; patch: string }
export type DiffRequest = { from?: string; path?: string } & (
  { to: 'index' | 'worktree' } | { to: 'commit'; toCommit: string }
);
export type PullStrategy = 'fast-forward-only' | 'merge' | 'rebase';
export type ResetMode = 'soft' | 'mixed' | 'hard';
type Paths = { paths: readonly string[] };
type Name = { name: string };
type Rename = Name & { newName: string; force: boolean };
type TransferRequest = { remote: string; refspecs: readonly string[] };

// Each handle is bound to one project. The adapter supplies transport authentication
// and unwraps the host result (reject on error); a conflicted Operation is still a result.
export interface GitCommands {
  git_inspect: [void, RepositorySummary];
  git_initialize: [GitIdentity, RepositorySummary];
  git_status: [void, GitStatus];
  git_stage: [Paths, RepositorySummary];
  git_stage_all: [void, RepositorySummary];
  git_unstage: [Paths, RepositorySummary];
  git_unstage_all: [void, RepositorySummary];
  git_discard: [Paths, RepositorySummary];
  git_commit: [{ message: string }, CommitSummary];
  git_amend: [{ message: string }, CommitSummary];
  git_history: [{ limit: number; start?: string }, readonly CommitSummary[]];
  git_commit_summary: [Revision, CommitSummary];
  git_diff: [DiffRequest, Diff];
  git_branches: [void, readonly Branch[]];
  git_create_branch: [Name & { start?: string; force: boolean }, Branch];
  git_delete_branch: [Name, RepositorySummary];
  git_rename_branch: [Rename, Branch];
  git_tags: [void, readonly Tag[]];
  git_create_tag: [Name & { target?: string; message: string; force: boolean }, Tag];
  git_delete_tag: [Name, RepositorySummary];
  git_stashes: [void, readonly Stash[]];
  git_create_stash: [{ message: string; includeUntracked: boolean; includeIgnored: boolean }, Stash];
  git_apply_stash: [{ index: number }, RepositorySummary];
  git_drop_stash: [{ index: number }, RepositorySummary];
  git_reset: [Revision & { mode: ResetMode }, RepositorySummary];
  git_cherry_pick: [Revision, Operation];
  git_revert: [Revision, Operation];
  git_restore_path: [RevisionPath, RepositorySummary];
  git_cleanup_state: [void, RepositorySummary];
  git_remotes: [void, readonly Remote[]];
  git_add_remote: [Name & { url: string }, Remote];
  git_delete_remote: [Name, RepositorySummary];
  git_rename_remote: [Rename, Remote];
  git_fetch: [TransferRequest, Transfer];
  git_push: [TransferRequest, Transfer];
  git_pull: [{ remote: string; branch: string; strategy: PullStrategy }, Transfer];
  git_clone: [{ url: string; branch?: string; identity: GitIdentity }, RepositorySummary];
  git_read_config: [void, readonly ConfigEntry[]];
  git_write_config: [{ key: 'user.email' | 'user.name'; value: string }, ConfigEntry];
  git_file_history: [{ path: string; limit: number }, readonly CommitSummary[]];
  git_read_file_at_revision: [RevisionPath, RevisionFile];
  git_materialize_revision: [Revision, Snapshot];
  git_release_revision_snapshot: [{ rootPath: string }, void];
  git_conflicts: [void, readonly Conflict[]];
  git_merge: [Revision & { fastForwardOnly: boolean }, Operation];
  git_rebase_start: [{ upstream: string; onto?: string }, Operation];
  git_rebase_continue: [void, Operation];
  git_abort_operation: [void, RepositorySummary];
}

export type GitCommand = keyof GitCommands;
export type GitRequest<K extends GitCommand> = GitCommands[K][0];
export type GitResult<K extends GitCommand> = GitCommands[K][1];
export type GitInvoke = <K extends GitCommand>(command: K, request: GitRequest<K>) => Promise<GitResult<K>>;

export type DiffEditor = 'CardDiff' | 'FontDiffView' | 'ImageDiff' | 'OcDiffEditor';
export type DiffSource =
  | { kind: 'empty' | 'worktree' }
  | { kind: 'snapshot'; snapshot: Snapshot }
  | { kind: 'text'; revision: string; content: string };
export interface GitDiffSession {
  editor: DiffEditor;
  path: string;
  beforeLabel?: string;
  left: DiffSource;
  right: DiffSource;
  /** Ownership moves to the editor until the comparison ends. */
  close(): Promise<void>;
}
export interface ChangeEditor {
  isCurrent(): boolean;
  compare(session: GitDiffSession): void;
}
export interface GitWorkbenchPorts {
  editIgnore?(): void;
  entryIcon?(path: string, directory: boolean): { icon: string; tone?: IconTone };
  trash(path: string): void;
  invoke: GitInvoke;
  openDiff(session: GitDiffSession): void | Promise<void>;
  openEditor(path: string): Promise<ChangeEditor | undefined>;
  confirm(action: string, subject: string): Promise<boolean>;
}
