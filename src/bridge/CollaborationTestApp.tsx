import { cleanup, mount, signal, untracked, View } from 'nsh';
import { Window } from 'nsh/desktop';
import { OpenCardNative } from 'opencard-native';
import { OpenCardShell, shellTitleBar } from '../features/shell/OpenCardShell';
import { nativeAppBridge } from './nativeAppBridge';
import { join, normalize } from './nativeFiles';

// Keep the fixture in its own temporary workspace. Everything after setup uses the app's real Git and editor ports.
function CollaborationDesktop() {
  const stream = OpenCardNative.createEventStream();
  const files = OpenCardNative.createWorkspace(stream);
  const git = OpenCardNative.createGit();
  const host = signal('starting');
  const shell = untracked(() => nativeAppBridge(true, status => host.set(status.endsWith('-headless') ? 'no-hwnd' : 'windows-host')));
  const root = join(normalize(JSON.parse(files.desktop(true)).home), 'project');
  const base = signal('');
  const head = signal('');
  async function checked(call: Promise<string>) {
    const result = JSON.parse(await call);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.value;
  }
  const commit = async (message: string) => {
    await checked(git.gitStageAll(root));
    const row = await checked(git.gitCommit(root, JSON.stringify({ message })));
    return row.shortId;
  };
  void shell.run(async () => {
    await shell.store.initialize();
    const write = (path: string, text: string) => files.fileAction('write', join(root, path), text);
    files.fileAction('mkdir', join(root, '.opencard'), '');
    files.fileAction('mkdir', join(root, 'notes'), '');
    write('.opencard/project.json', '{"name":"Collaboration"}');
    write('notes/a.md', 'base A\n');
    await checked(git.gitInitialize(root, JSON.stringify({ name: 'QA', email: 'qa@example.invalid' })));
    base.set(await commit('A'));
    write('b.md', 'unrelated B\n');
    head.set(await commit('B'));
    write('notes/a.md', 'index\n');
    await checked(git.gitStage(root, JSON.stringify({ paths: ['notes/a.md'] })));
    write('notes/a.md', 'disk\n');
    write('new.md', 'no history\n');
    await shell.openProject(root);
  });
  cleanup(() => { stream.close(); git.dispose(); files.dispose(); stream.dispose(); });
  return <View testID={'base:' + base()} style={{ flex: 1 }}>
    <View testID={'head:' + head()} style={{ flex: 1 }}>
      <View testID={host()} style={{ flex: 1 }}>
        <View testID={[shell.route(), shell.allTabs().length, shell.current()?.id].join(':')} style={{ flex: 1 }}>
          <OpenCardShell controller={shell} autoTutorial={false} restoreWindow={false} startupNotes={false} />
        </View>
      </View>
    </View>
  </View>;
}

mount(() => <Window id="main" title="OpenCard" closeOnPress={false} titleBar={shellTitleBar}
  defaultSize={{ width: 1440, height: 900 }}><CollaborationDesktop /></Window>);
