import { mount, signal, View } from 'nsh';
import { OcButton } from './OcButton';
import { OcCheckbox } from './OcCheckbox';
import { OcSwitch } from './OcSwitch';
import { OcText } from './OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';

export function TestApp() {
  const checked = signal(false);
  const enabled = signal(false);
  return <ThemeProvider>
    <View style={{ gap: 8, padding: 16 }}>
      <OcCheckbox testID="check" label="Accept" checked={checked()} onChange={value => checked.set(value)} />
      <OcCheckbox testID="mixed" label="All" indeterminate={!checked()} checked={checked()} onChange={checked.set} />
      <OcSwitch testID="switch" label="Sync" checked={enabled()} onChange={value => enabled.set(value)} />
      <OcButton testID="button" variant="solid" label="Save" />
      <OcText testID="states">{checked() ? 'checked' : 'unchecked'} / {enabled() ? 'on' : 'off'}</OcText>
    </View>
  </ThemeProvider>;
}
mount(TestApp);
