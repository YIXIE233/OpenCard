import { signal, View } from 'nsh';
import { OpenCardNative } from 'opencard-native';
import { OcButton, OcDialog, OcText } from '../components';
import { GitWorkbench } from '../features/version-control/GitWorkbench';
import type { GitInvoke, GitResult, GitStatus, GitWorkbenchPorts } from '../features/version-control/gitPorts';
import type { ShellController } from '../features/shell/controller';
import type { Sessions } from './sessions';
import { join, tabFor } from './nativeFiles';

export function nativeGit(docs: Sessions, shell: () => ShellController) {
  const handle = OpenCardNative.createGit();
  const listeners = new Set<() => void>();
  const status = signal<GitStatus | undefined>(undefined);
  const showing = signal(false);
  const approval = signal<{ action: string; subject: string; resolve(ok: boolean): void } | null>(null);
  let serial = 0;
  let closed = false;
  const invoke: GitInvoke = async (command, request) => {
    const root = docs.root();
    const name = command.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()) as keyof typeof handle;
    const method = handle[name] as (path: string, data?: string) => Promise<string>;
    const args = command === 'git_release_revision_snapshot'
      ? [(request as { rootPath: string }).rootPath] as const
      : request === undefined ? [root] as const
      : [root, JSON.stringify({ ...request, authentication: { type: 'anonymous' } })] as const;
    const result = JSON.parse(await method.call(handle, ...args));
    if (!result.ok) throw new Error(result.error?.message ?? JSON.stringify(result.error));
    if (command === 'git_status' && !closed && root === docs.root()) status.set(result.value);
    return result.value as GitResult<typeof command>;
  };
  const ports: GitWorkbenchPorts = {
    invoke,
    subscribe(refresh) { listeners.add(refresh); return () => listeners.delete(refresh); },
    editIgnore() { void shell().openFile('.gitignore'); },
    openConflict(path) { void shell().openFile(path); },
    openDiff(diff) {
      const tab = tabFor(docs.root(), diff.path);
      const id = 'diff:' + (++serial) + ':' + tab.path;
      docs.diffs.set(id, diff);
      shell().store.tabs({ kind: 'open', tab: { ...tab, id, mode: 'diff', title: 'Δ ' + tab.title } });
      shell().command('workbench');
    },
    confirm(action, subject) {
      return new Promise(resolve => approval.set({ action, subject, resolve }));
    },
  };
  function decide(ok: boolean) { approval()?.resolve(ok); approval.set(null); }
  function Panel() {
    return <View style={{ flex: 1, minHeight: 0 }}>
      <GitWorkbench ports={ports} testID="git-workbench" />
      {!!approval() && <OcDialog open title={approval()!.action} onRequestClose={() => decide(false)}
        footer={<OcButton label="OK" variant="solid" onPress={() => decide(true)} />}>
        <OcText>{approval()!.subject}</OcText>
      </OcDialog>}
    </View>;
  }
  function refresh() {
    if (!docs.root()) { status.set(undefined); return; }
    if (listeners.size) for (const notify of listeners) notify();
    else void invoke('git_status', undefined).catch(() => status.set(undefined));
  }
  const gitStatus = () => new Map(status()?.entries.map(e => [join(docs.root(), e.path),
    e.conflicted ? '!' : e.worktreeDeleted ? 'D' : e.worktreeNew ? 'A' : 'M']));
  return {
    gitStatus, refresh, showing, Panel, branch: () => status()?.repository.currentBranch ?? '',
    needsInitialization: () => status()?.repository.initialized === false,
    dispose() { closed = true; decide(false); handle.dispose(); },
  };
}
