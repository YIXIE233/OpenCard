import { mount, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { TipBar } from './TipBar';
import { createTipStore } from './tipStore';

function TipTestApp() {
  const sent = signal('');
  const store = createTipStore({
    random: () => 0,
    translate: key => `[${key}]`,
    onTip: message => sent.set(message),
  });
  return <ThemeProvider reduceMotion>
    <View style={{ padding: 16, gap: 12 }}>
      <OcButton testID="show-tip" label="Show tip" onPress={() => store.showNextTip()} />
      <OcText testID="sent">{sent()}</OcText>
      <TipBar store={store} />
    </View>
  </ThemeProvider>;
}
mount(TipTestApp);
