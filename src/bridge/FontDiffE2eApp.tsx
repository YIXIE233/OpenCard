import { mount, untracked } from 'nsh';
import { Window } from 'nsh/desktop';
import { FontDiffView } from '../components/editors/FontDiffView';
import { OpenCardShell, shellTitleBar } from '../features/shell/OpenCardShell';
import { t } from '../foundation/i18n';
import { nativeAppBridge } from './nativeAppBridge';
import { specimenPort } from './nativeMedia';

// Same physical Windows faces as the Rust isolation test. No copied or bundled system fonts.
function FontComparison() {
  const { face, specimen } = specimenPort();
  const regular = 'C:/Windows/Fonts/msyh.ttc';
  const bold = 'C:/Windows/Fonts/msyhbd.ttc';
  const before = face(regular, 0);
  const after = face(bold, 1);
  if (before.byteDigest === after.byteDigest) throw new Error('Expected two different font files');
  console.log('Microsoft YaHei font bytes', before.byteDigest, after.byteDigest);
  return <FontDiffView testID="native-font-comparison" ports={{ specimen }} baseSizePx={56}
    sample="OpenCard 字体预览 012345"
    before={{ label: t('editorUi.before') + ' · Microsoft YaHei', identity: before,
      file: { source: regular, style: 'upright', weight: 'normal' } }}
    after={{ label: t('editorUi.after') + ' · Microsoft YaHei', identity: after,
      file: { source: bold, style: 'upright', weight: 'bold' } }} />;
}

function FontDiffDesktop() {
  const shell = untracked(() => nativeAppBridge(true));
  shell.bridge.editors!['font-preview'] = FontComparison;
  void shell.run(async () => {
    await shell.store.initialize();
    await shell.bridge.openTutorial!();
    shell.store.tabs({ kind: 'open', tab: {
      id: 'diff:msyh.ttc', path: 'msyh.ttc', title: 'Δ Microsoft YaHei', editorId: 'font-preview', mode: 'diff',
    } });
  });
  return <OpenCardShell controller={shell} autoTutorial={false} restoreWindow={false} />;
}

mount(() => <Window id="main" title="OpenCard" backdrop="sidebar" closeOnPress={false}
  titleBar={shellTitleBar} defaultSize={{ width: 1440, height: 900 }}>
  <FontDiffDesktop />
</Window>);
