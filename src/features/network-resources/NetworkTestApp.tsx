import { mount, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { NetworkPolicyBadge } from './NetworkPolicyBadge';
import { RemoteResourcePolicyDialog } from './RemoteResourcePolicyDialog';
import type { RemoteResourcePolicy } from './networkPolicy';

function NetworkTestApp() {
  const open = signal(false);
  const saved = signal('');
  const policy = signal<RemoteResourcePolicy>({ mode: 'allowlist', allowedHosts: ['example.com'] });
  return <ThemeProvider reduceMotion>
    <View style={{ padding: 16, gap: 12, width: 640 }}>
      <NetworkPolicyBadge policy={policy()} />
      <OcButton label="Edit policy" onPress={() => open.set(true)} />
      <OcText testID="saved">{saved()}</OcText>
      <RemoteResourcePolicyDialog
        open={open()}
        policy={policy()}
        onRequestClose={() => open.set(false)}
        onSave={next => { policy.set(next); saved.set(JSON.stringify(next)); }}
      />
    </View>
  </ThemeProvider>;
}
mount(NetworkTestApp);
