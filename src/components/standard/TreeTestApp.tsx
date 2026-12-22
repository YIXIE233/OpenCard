import { mount, signal, View } from 'nsh';
import { OcTree } from './OcTree';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';

function TreeTestApp() {
  const keys = Array.from({ length: 200 }, (_, index) => 'Item ' + index);
  const data = { rootKeys: keys, items: new Map(keys.map(label => [label, { label }])), children: new Map() };
  const filter = signal('');
  const selected = signal<readonly string[]>([]);
  return <View style={{ width: 320 }}>
    <OcButton label="Filter" onPress={() => filter.set('Item 198')} />
    <OcButton label="Clear" onPress={() => filter.set('')} />
    <OcText testID="result">{selected().join(',')}</OcText>
    <OcTree testID="tree" style={{ height: 192 }} data={data} virtualized filter={filter()}
      selectedKeys={selected()} scrollToSelection onSelectionChange={e => selected.set(e.selectedKeys)} />
    <OcButton label="Reveal" onPress={() => selected.set(['Item 150'])} />
  </View>;
}
mount(TreeTestApp);
