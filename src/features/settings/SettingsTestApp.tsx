import { host, mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { defaultSettings } from './model';
import type { SettingsPorts, SettingsState } from './model';
import { SettingsDialog } from './SettingsDialog';

let clipboard = '';
const GiB = 1024 * 1024 * 1024;

export function SettingsTestApp() {
  const open = signal(false);
  const state = signal<SettingsState>({
    ...defaultSettings(), publisherKey: 'publisher-test01',
  });
  const cleared = signal(0);
  const checked = signal(0);
  const savedCommitter = signal('');
  const ports: SettingsPorts = {
    cacheUsage: { packages: Math.round(1.5 * GiB), network: Math.round(0.25 * GiB), staged: 1024 },
    projectOpen: false,
    onClearCache: () => cleared.set(cleared() + 1),
    onCheckUpdates: () => checked.set(checked() + 1),
    onCopyTheme: text => { clipboard = text; },
    onReadTheme: () => clipboard || null,
    onRegeneratePublisherKey: () => 'publisher-regenerated',
  };
  const apply = (next: SettingsState) => state.set(next);
  const summary = (v: SettingsState) => 'lang=' + v.language + ' theme=' + v.theme
    + ' tips=' + (v.tipsEnabled ? 1 : 0) + ' glass=' + v.glassIntensity
    + ' font=' + v.baseFontSize + ' backdrop=' + (v.backdrop ? 1 : 0)
    + ' speed=' + v.speed + ' net=' + v.networkMode
    + ' hosts=' + v.allowedHosts.join(',')
    + ' autoSave=' + (v.autoSave ? 1 : 0) + ' key=' + v.publisherKey;
  return (
    <ThemeProvider
      theme={state().theme === 'light' ? 'light' : 'dark'}
      overrides={state().overrides} accentNeighborAngle={state().accentNeighborAngle}
      speed={state().speed} backdrop={state().backdrop} glassIntensity={state().glassIntensity}
    >
      {host.params.fullPage ? <View style={{ flex: 1 }}>
        <SettingsDialog fullPage open value={state()} onChange={apply} ports={ports}
          onSave={async () => savedCommitter.set(state().committerName)} onClose={() => open.set(false)} />
        <OcText testID="saved-committer">{savedCommitter()}</OcText>
      </View> : <View style={{ padding: 16, gap: 12 }}>
        <OcButton label="Open settings" onPress={() => open.set(true)} />
        <OcText testID="state">{summary(state())}</OcText>
        <OcText testID="ports">{'cleared:' + cleared() + ' checked:' + checked()}</OcText>
        <SettingsDialog
          open={open()} value={state()} onChange={apply}
          onClose={() => open.set(false)} ports={ports}
        />
      </View>}
    </ThemeProvider>
  );
}
mount(SettingsTestApp);
