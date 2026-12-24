import { cleanup, host, mount, untracked } from 'nsh';
import { Window } from 'nsh/desktop';
import { OpenCardNative } from 'opencard-native';
import { OpenCardShell, shellTitleBar } from '../features/shell/OpenCardShell';
import { nativeAppBridge } from './nativeAppBridge';
import { join, normalize } from './nativeFiles';

// Only seed the filesystem. Gestures, notifications, tabs and refreshes all go through the production shell.
function ExplorerDesktop() {
  const stream = OpenCardNative.createEventStream();
  const files = OpenCardNative.createWorkspace(stream);
  const home = normalize(JSON.parse(files.desktop(true)).home);
  const root = join(home, 'project');
  const shell = untracked(() => nativeAppBridge(true));
  void shell.run(async () => {
    await shell.store.initialize();
    for (const dir of ['.opencard', 'archive', 'empty', 'cards/sub']) files.fileAction('mkdir', join(root, dir), '');
    files.fileAction('create', join(root, '.opencard/project.json'), '{"name":"Drop"}');
    for (const path of ['archive/a.txt', 'cards/sub/leaf.txt', 'cards/sub/other.txt', 'a.txt', 'b.txt']) {
      files.fileAction('create', join(root, path), path);
    }
    files.fileAction('create', join(home, 'incoming.txt'), 'outside');
    if (host.params.packages) {
      const folder = join(root, '.opencard/packages');
      files.fileAction('mkdir', join(folder, 'nested'), '');
      for (const name of ['bad.OCPACK', 'notes.txt', 'nested/skip.ocpack']) {
        files.fileAction('create', join(folder, name), 'not a package');
      }
      await files.packBuild(JSON.stringify({
        outputPath: join(folder, 'custom.ocpack'), author: 'alice', name: 'icons', version: '1.2.0',
        title: 'Real package', cover: 'cover.svg', texts: [{ archivePath: 'cover.svg',
          text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10" fill="#563abb"/></svg>',
        }],
      }));
    }
    await shell.openProject(root);
  });
  cleanup(() => { stream.close(); files.dispose(); stream.dispose(); });
  return <OpenCardShell controller={shell} autoTutorial={false} restoreWindow={false} startupNotes={false} />;
}

mount(() => <Window id="main" title="OpenCard" closeOnPress={false} titleBar={shellTitleBar}
  defaultSize={{ width: 1440, height: 1000 }}><ExplorerDesktop /></Window>);
