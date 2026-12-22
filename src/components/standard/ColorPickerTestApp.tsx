import { mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { OcColorPicker } from './OcColorPicker';

export function ColorPickerTestApp() {
  const color = signal('#112233');
  const preview = signal('none');
  const committed = signal('none');
  const events = signal<string[]>([]);
  return <ThemeProvider>
    <View style={{ gap: 8, padding: 16 }}>
      <OcColorPicker variant="field" label="Color" value={color()}
        onPreview={value => preview.set(value)}
        onCommit={value => { committed.set(value); color.set(value); }} />
      <OcText>preview: {preview()} / commit: {committed()}</OcText>
      <OcColorPicker label="Swatch" value={color()}
        onPreview={v => { preview.set(v); events.update(list => [...list, 'preview']); }}
        onCommit={value => { committed.set(value); color.set(value); events.update(list => [...list, 'commit']); }} />
      <OcText testID="events">{events().join(',')}</OcText>
    </View>
  </ThemeProvider>;
}
mount(ColorPickerTestApp);
