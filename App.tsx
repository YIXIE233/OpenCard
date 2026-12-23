import { host, mount, signal, untracked, View } from 'nsh';
import { Window } from 'nsh/desktop';
import numeric from './assets/fonts/JetBrainsMono-numeric.ttf';
import { OpenCardShell } from './src/features/shell/OpenCardShell';
import { nativeAppBridge } from './src/bridge/nativeAppBridge';

function App() {
  // NSH registers imported TTF assets before the first frame.
  if (numeric !== 'OpenCard Numeric') console.warn('Unexpected numeric font family:', numeric);
  const temporary = host.params.temporaryWorkspace === true;
  const status = signal('starting');
  const shell = untracked(() => nativeAppBridge(temporary, id => status.set(id)));
  return <View testID={temporary ? status() : 'opencard'} style={{ flex: 1 }}>
    <OpenCardShell controller={shell} autoTutorial={!temporary} restoreWindow={!temporary} />
  </View>;
}

mount(() => <Window id="main" title="OpenCard" backdrop="sidebar" closeOnPress={false}
  titleBar={{ style: 'hidden', height: 40, controls: 'system' }}
  defaultSize={{ width: 1440, height: 900 }} minSize={{ width: 640, height: 420 }}>
  <App />
</Window>);
