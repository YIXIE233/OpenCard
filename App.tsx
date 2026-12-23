import { host, mount, signal, untracked, View } from 'nsh';
import { windowSizes } from './src/features/app-state';
import { Window } from 'nsh/desktop';
import numeric from './assets/fonts/JetBrainsMono-numeric.ttf';
import { OpenCardShell, shellTitleBar } from './src/features/shell/OpenCardShell';
import { nativeAppBridge } from './src/bridge/nativeAppBridge';

function App() {
  // NSH registers imported TTF assets before the first frame.
  if (numeric !== 'OpenCard Numeric') console.warn('Unexpected numeric font family:', numeric);
  const temporary = host.params.temporaryWorkspace === true;
  const status = signal('starting');
  const shell = untracked(() => nativeAppBridge(temporary, id => status.set(id)));
  return <View testID={temporary ? status() : 'opencard'} style={{ flex: 1 }}>
    <OpenCardShell controller={shell} autoTutorial={!temporary} restoreWindow={!temporary} startupNotes={!temporary}
      reduceMotion={temporary && host.params.reduceMotion === true} />
  </View>;
}

const { initial, minimum } = windowSizes();

mount(() => <Window id="main" title="OpenCard" backdrop="none" closeOnPress={false}
  titleBar={shellTitleBar}
  defaultSize={initial} minSize={minimum}>
  <App />
</Window>);
