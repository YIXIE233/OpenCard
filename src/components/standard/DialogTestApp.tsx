import { mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import { OcDialog } from './OcDialog';

export function DialogTestApp() {
  const open = signal(false);
  const focus = signal(false);
  return <ThemeProvider>
    <View style={{ padding: 16 }}>
      <OcButton label="Open preferences" onPress={() => open.set(true)} />
      <OcDialog open={open()} title="Preferences" scrollable={false}
        footer={<View testID="close" focusable role="button" onFocus={() => focus.set(true)}
          onBlur={() => focus.set(false)} onPress={() => open.set(false)}>
          <OcText>{focus() ? 'Close focused' : 'Close'}</OcText>
        </View>}
        onRequestClose={() => open.set(false)}>
        <OcText>Dialog body</OcText>
      </OcDialog>
    </View>
  </ThemeProvider>;
}
mount(DialogTestApp);
