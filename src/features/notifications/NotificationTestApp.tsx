import { mount, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { NotificationHistory } from './NotificationHistory';
import { NotificationStack } from './NotificationStack';
import { createNotificationStore } from './notificationStore';

function NotificationTestApp() {
  const acted = signal('');
  const store = createNotificationStore({ autoDismissMs: 0 });
  const fire = () => store.add({
    message: 'Saved draft',
    severity: 'success',
    icon: 'mdiCheck',
    actions: [{ id: 'undo', label: 'Undo', onPress: () => acted.set('undo') }],
  });
  return <ThemeProvider reduceMotion>
    <View style={{ padding: 16, gap: 12 }}>
      <OcButton testID="fire" label="Fire notice" onPress={fire} />
      <OcText testID="acted">{acted()}</OcText>
      <NotificationStack store={store} />
      <NotificationHistory store={store} />
    </View>
  </ThemeProvider>;
}
mount(NotificationTestApp);
