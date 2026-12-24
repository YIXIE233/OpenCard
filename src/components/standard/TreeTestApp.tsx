import { host, mount, signal, View } from 'nsh';
import { OcTree } from './OcTree';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';

function TreeTestApp() {
  const plain = !!host.params.plain;
  const keys = Array.from({ length: plain ? 12 : 200 }, (_, index) => 'Item ' + index);
  const snapshot = (updated = false) => ({
    rootKeys: keys, children: new Map([['Item 0', ['First child']], ['Item 199', ['Late child']]]),
    items: new Map([...keys, 'First child', 'Late child'].map(key => [
      key, { label: updated && key === 'Item 1' ? 'Updated sibling' : key, renamable: true },
    ])),
  });
  const data = signal(snapshot());
  const committed = signal('');
  const filter = signal('');
  const selected = signal<readonly string[]>([]);
  const expanded = signal<readonly string[]>([]);
  return <View style={{ width: 320 }}>
    <OcButton label="Filter" onPress={() => filter.set('Item 198')} />
    <OcButton label="Clear" onPress={() => filter.set('')} />
    <OcText testID="result">{selected().join(',')}</OcText>
    <OcTree testID="tree" style={{ height: host.params.short ? 88 : 192 }} data={data()}
      virtualized={!plain} fill={plain} filter={filter()}
      selectionMode={host.params.multiple ? 'multiple' : 'single'}
      expandedKeys={expanded()}
      onRenameCommit={e => committed.set(e.name)}
      selectedKeys={selected()} scrollToSelection={!host.params.manual} onSelectionChange={e => selected.set(e.selectedKeys)} />
    <OcButton label="Reveal" onPress={() => selected.set(['Item 150'])} />
    <OcButton label="Expand first" onPress={() => expanded.set(['Item 0'])} />
    <OcButton label="Select hidden" onPress={() => selected.set(['Late child'])} />
    <OcButton label="Expand last" onPress={() => expanded.set(['Item 0', 'Item 199'])} />
    <View testID="refresh" onMouseEnter={() => data.set(snapshot(true))} style={{ height: 24 }}>
      <OcText testID="committed">{committed()}</OcText>
    </View>
  </View>;
}
mount(TreeTestApp);
