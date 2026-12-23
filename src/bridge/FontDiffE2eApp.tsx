import { mount, signal, untracked, View } from 'nsh';
import type { FontSpecimenPort } from '../components/editors/FontSpecimenPort';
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
  const rendered = signal('');
  const frames = new Map<string, Set<string>>();
  const measured: FontSpecimenPort = {
    async renderSpecimen(request) {
      const result = await specimen.renderSpecimen(request);
      if (!result.frame) throw new Error('Native specimen did not return a frame');
      const key = request.sample + ':' + request.baseSizePx;
      const sides = frames.get(key) ?? new Set<string>();
      frames.set(key, sides);
      sides.add(request.identity.byteDigest);
      if (sides.has(before.byteDigest) && sides.has(after.byteDigest)) rendered.set('physical-pair:' + request.baseSizePx);
      return result;
    },
  };
  return <View testID={rendered()} style={{ flex: 1 }}>
    <FontDiffView testID="native-font-comparison" ports={{ specimen: measured }} baseSizePx={56}
    sample="OpenCard 字体预览 012345"
    before={{ label: t('editorUi.before') + ' · Microsoft YaHei', identity: before,
      file: { source: regular, style: 'upright', weight: 'normal' } }}
    after={{ label: t('editorUi.after') + ' · Microsoft YaHei', identity: after,
      file: { source: bold, style: 'upright', weight: 'bold' } }} />
  </View>;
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
