import { mount, signal, View } from 'nsh';
import { OcAlbum, OcButton, OcDirectorySelector, OcPanel, OcText } from '../index';
import { ThemeProvider } from '../../theme';

function CatalogTestApp() {
  const selected = signal<readonly string[]>([]);
  const keys = ['Cover A', 'Cover B'];
  const data = { rootKeys: keys, items: new Map(keys.map(label => [label, { label }])), children: new Map() };
  const scope = {
    key: 'art', label: 'Artwork', prefix: 'art:',
    readDirectory: async () => [{ name: 'map.png' }, { name: 'notes.txt' }, { name: 'cover.jpg' }],
  };
  return <ThemeProvider reduceMotion>
    <OcPanel gap="1" padding="2" radius="md" testID="panel">
      <View style={{ flexDirection: 'row' }}>
        {(['sm', 'md', 'lg'] as const).map(size =>
          <OcButton testID={size} size={size} icon="mdiFileOutline" accessibilityLabel={size} />)}
      </View>
      <OcDirectorySelector scope={scope} filter={{ target: 'file', pattern: '*.{png,jpg}' }} view="list"
        style={{ height: 164 }} modelValue={selected()} onUpdateModelValue={selected.set} />
      <OcText testID="selection">{selected().join(',')}</OcText>
      <OcAlbum data={data} selectedKeys={selected()} onSelectionChange={event => selected.set(event.selectedKeys)} />
    </OcPanel>
  </ThemeProvider>;
}
mount(CatalogTestApp);
