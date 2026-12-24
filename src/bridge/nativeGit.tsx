import { signal, View } from 'nsh';
import { OpenCardNative } from 'opencard-native';
import { OcButton, OcDialog, OcText } from '../components';
import { GitWorkbench } from '../features/version-control/GitWorkbench';
import { createGitWorkbench } from '../features/version-control/gitController';
import type { GitController } from '../features/version-control/gitController';
import type { GitInvoke, GitResult } from '../features/version-control/gitPorts';
import type { ShellController } from '../features/shell/controller';
import { resolveWorkspaceEntryIcon } from '../features/workspace/editorResolver';
import type { Sessions } from './sessions';
import { join, tabFor } from './nativeFiles';

export function nativeGit(docs: Sessions, shell: () => ShellController) {
  const handle = OpenCardNative.createGit();
  const project = signal<GitController | undefined>(undefined);
  const approval = signal<{ action: string; subject: string; resolve(ok: boolean): void } | null>(null);
  let serial = 0;
  let closed = false;
  function decide(ok: boolean) { approval()?.resolve(ok); approval.set(null); }
  function reset() {
    decide(false);
    project()?.dispose();
    project.set(undefined);
  }
  function activate() {
    const root = docs.root();
    const live = () => !closed && root === docs.root() && project() === git;
    const check = () => { if (!live()) throw new Error('Project changed'); };
    const invoke: GitInvoke = async (command, request) => {
      // A multi-command checkpoint must never resolve a later operation against a different project.
      if (command !== 'git_release_revision_snapshot') check();
      const name = command.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()) as keyof typeof handle;
      const method = handle[name] as (path: string, data?: string) => Promise<string>;
      const args = command === 'git_release_revision_snapshot'
        ? [(request as { rootPath: string }).rootPath] as const
        : request === undefined ? [root] as const
        : [root, JSON.stringify({ ...request, authentication: { type: 'anonymous' } })] as const;
      const result = JSON.parse(await method.call(handle, ...args));
      if (!result.ok) throw new Error(result.error?.message ?? JSON.stringify(result.error));
      return result.value as GitResult<typeof command>;
    };
    const git: GitController = createGitWorkbench({
      invoke,
      entryIcon: resolveWorkspaceEntryIcon,
      trash(path) { check(); docs.ws.trashPath(join(root, path)); },
      editIgnore() {
        void shell().run(async () => {
          check();
          const path = join(root, '.gitignore');
          if (!docs.ws.fileKind(path)) docs.ws.fileAction('create', path, '');
          await shell().openFile(path);
        });
      },
      async openEditor(path) {
        check();
        const app = shell();
        await app.openFile(path);
        const tab = app.current();
        if (!live() || !tab || tab.path !== path || tab.mode === 'diff') return;
        const doc = docs.get(tab);
        const previous = doc.comparison();
        return {
          isCurrent: () => live() && app.current()?.id === tab.id && app.current()?.path === path
            && docs.owns(tab.id, doc) && doc.comparison() === previous,
          compare(diff) { void app.run(() => doc.setComparison(diff)); },
        };
      },
      openDiff(diff) {
        check();
        const tab = tabFor(root, diff.path);
        const id = 'diff:' + (++serial) + ':' + tab.path;
        docs.diffs.set(id, diff);
        shell().store.tabs({ kind: 'open', tab: { ...tab, id, mode: 'diff', title: 'Δ ' + tab.title } });
        shell().command('workbench');
      },
      confirm(action, subject) {
        check();
        return new Promise(resolve => approval.set({ action, subject, resolve }));
      },
    });
    project.set(git);
    void git.refresh();
  }
  function Panel() {
    return <View style={{ flex: 1, minHeight: 0 }}>
      {project() && <GitWorkbench git={project()!} testID="git-workbench" />}
      {!!approval() && <OcDialog open title={approval()!.action} onRequestClose={() => decide(false)}
        footer={<OcButton label="OK" variant="solid" onPress={() => decide(true)} />}>
        <OcText>{approval()!.subject}</OcText>
      </OcDialog>}
    </View>;
  }
  const gitStatus = () => new Map(project()?.status()?.entries.map(e => [join(docs.root(), e.path),
    e.conflicted ? '!' : e.worktreeDeleted ? 'D' : e.worktreeNew ? 'A' : 'M']));
  return {
    gitStatus, refresh: () => project()?.refresh(), activate, reset, Panel,
    branch: () => project()?.repository()?.currentBranch ?? '',
    needsInitialization: () => project()?.repository()?.initialized === false,
    dispose() { closed = true; reset(); handle.dispose(); },
  };
}
