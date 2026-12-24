import { mount, signal, View } from 'nsh';
import { OcButton, OcText } from '../../components/base/index';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { GitWorkbench } from './GitWorkbench';
import { createGitWorkbench } from './gitController';
import type { CommitSummary, GitInvoke, GitStatusEntry, GitWorkbenchPorts, RepositorySummary } from './gitPorts';

function GitTestApp() {
  const result = signal('');
  const writes = signal<string[]>([]);
  let morePaths = false;
  let mode = 'clean';
  let staged = false;
  let saved = false;
  let initialized = true;
  const row: CommitSummary = {
    id: 'abc123', shortId: 'abc', authorName: 'Sandy', authorEmail: 'author@example.org',
    authoredAtSeconds: 1700000000, message: 'Cover artwork', summary: 'Cover artwork',
    parentIds: ['parent', 'fork'], changedFiles: [{ path: 'cover.png', status: 'modified' }],
  };
  const repository = (): RepositorySummary => ({
    head: initialized ? row.id : null, currentBranch: 'main', projectRoot: 'D:/fixture',
    hasChanges: !saved, state: mode, hasConflicts: mode !== 'clean' && !staged, initialized,
  });
  const entry = (): GitStatusEntry => ({
    path: 'cover.png', worktreeModified: !staged, worktreeDeleted: false, worktreeNew: false,
    indexModified: staged, indexDeleted: false, indexNew: false, ignored: false, conflicted: repository().hasConflicts,
  });
  const invoke: GitInvoke = (async (command: string, request?: { message?: string; revision?: string; paths?: string[] }) => {
    if (['git_stage', 'git_unstage_all', 'git_commit'].includes(command)) {
      writes.update(previous => [...previous, command + (request?.paths ? ':' + request.paths.join(',') : '')]);
    }
    switch (command) {
      case 'git_inspect': return repository();
      case 'git_status': return { repository: repository(), entries: saved ? [] : !morePaths ? [entry()] : [
        entry(), { ...entry(), path: '.config/a.md', worktreeNew: true },
        { ...entry(), path: 'deleted.md', indexDeleted: true },
        { ...entry(), path: 'missing.md', worktreeDeleted: true },
        { ...entry(), path: 'new/', worktreeNew: true },
      ] };
      case 'git_stage': case 'git_stage_all': staged = true; break;
      case 'git_unstage': case 'git_unstage_all': staged = false; break;
      case 'git_commit': case 'git_amend':
        saved = true;
        result.set(command + ':' + request?.message);
        return row;
      case 'git_history': return [row];
      case 'git_file_history': return [];
      case 'git_commit_summary': return row;
      case 'git_materialize_revision': return { revision: request?.revision, rootPath: 'snap/' + request?.revision };
      case 'git_release_revision_snapshot': return;
      case 'git_conflicts': return [];
      case 'git_rebase_continue': case 'git_abort_operation': mode = 'clean'; result.set(command); break;
      case 'git_initialize': initialized = true; result.set(command); break;
      case 'git_branches': return [{ name: 'trunk', current: true, local: true, target: row.id }];
      case 'git_tags': return [{ name: 'release-1', target: row.id }];
      case 'git_stashes': return [{ index: 0, message: 'local draft', id: row.id }];
      case 'git_remotes': return [{ name: 'origin', url: 'https://example.org/demo', pushUrl: null }];
      case 'git_read_config': return [{ key: 'user.name', value: 'Sam' }, { key: 'user.email', value: 'sam@example.org' }];
      case 'git_write_config': result.set(command); return request;
      case 'git_fetch': result.set(command); return { outcome: 'up to date' };
      default: throw new Error(command);
    }
    return repository();
  }) as GitInvoke;
  const ports: GitWorkbenchPorts = {
    invoke,
    confirm: async () => true,
    trash: path => result.set('trash:' + path),
    async openEditor(path) {
      result.set('open:' + path);
      return { isCurrent: () => true, compare: () => result.set('compare:' + path) };
    },
    openDiff: async session => { result.set(session.editor + ':' + session.path); await session.close(); },
  };
  const git = createGitWorkbench(ports);
  return <ThemeProvider reduceMotion>
    <View style={{ flex: 1 }}>
      <GitWorkbench git={git} />
      <OcText testID="event">{result()}</OcText>
      <OcText testID="writes">{writes().join('|')}</OcText>
      <OcButton label="Paths" onPress={() => { morePaths = true; git.refresh(); }} />
      <OcButton label="Conflict" onPress={() => { mode = 'rebasemerge'; git.refresh(); }} />
      <OcButton label="Uninitialized" onPress={() => { initialized = false; git.refresh(); }} />
    </View>
  </ThemeProvider>;
}
mount(GitTestApp);
