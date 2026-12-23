import { mount, untracked } from 'nsh';
import { Window } from 'nsh/desktop';
import { OpenCardNative } from 'opencard-native';
import { OpenCardShell, shellTitleBar } from '../features/shell/OpenCardShell';
import { nativeAppBridge } from './nativeAppBridge';
import { join } from './nativeFiles';

// Use the production session registry and file URI loader, not injected image dimensions.
function ImageSessionDesktop() {
  const shell = untracked(() => nativeAppBridge(true));
  void shell.run(async () => {
    await shell.store.initialize();
    await shell.bridge.openTutorial!();
    const root = shell.store.project();
    if (!root) throw new Error('No temporary tutorial workspace');
    const stream = OpenCardNative.createEventStream();
    const files = OpenCardNative.createWorkspace(stream);
    try {
      for (const name of ['A 100%.svg', 'B.svg']) {
        files.fileAction('write', join(root, name),
          '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#3088ef"/></svg>');
        await shell.openFile(name);
      }
    } finally { stream.close(); files.dispose(); stream.dispose(); }
  });
  return <OpenCardShell controller={shell} autoTutorial={false} restoreWindow={false} startupNotes={false} />;
}

mount(() => <Window id="main" title="OpenCard" closeOnPress={false} titleBar={shellTitleBar}
  defaultSize={{ width: 1440, height: 900 }}>
  <ImageSessionDesktop />
</Window>);
