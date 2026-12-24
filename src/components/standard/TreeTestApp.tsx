import { cleanup, host, keymap, mount, signal, View } from 'nsh';
import { OcTree } from './OcTree';
import { useTreeDragHints } from './ocTreeDrag';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import { useOcTheme } from '../../theme/ThemeProvider';

function DragTrees() {
  const theme = useOcTheme();
  const keys = ['First', 'Pressed', 'Target', 'Blocked'];
  const scroll = !!host.params.scroll;
  if (scroll) keys.push(...Array.from({ length: 60 }, (_, i) => 'Row ' + (4 + i)));
  const data = {
    rootKeys: keys, children: new Map(),
    items: new Map(keys.map(label => [label, { label, draggable: true }])),
  };
  const moved = signal('none');
  const selected = signal('none');
  const plans = signal(0);
  const hints = signal(!host.params.noHints);
  const filter = signal('');
  cleanup(keymap.bind('h', () => hints.set(!hints())));
  cleanup(keymap.bind('x', () => filter.set('Target')));
  // Observe the frame clock without driving the preview. A 110 ms capture need not paint a frame at exactly 110 ms.
  function traceRelease() {
    const start = performance.now();
    const elapsed: number[] = [];
    function sample(now: number) {
      if (now - start > 110) { console.log('Tree rAF through +110 ms', JSON.stringify(elapsed)); return; }
      elapsed.push(now - start);
      frame = requestAnimationFrame(sample);
    }
    frame = requestAnimationFrame(sample);
  }
  let frame: number | undefined;
  cleanup(() => cancelAnimationFrame(frame));
  const tree = (id: string) => <OcTree testID={id} data={data} selectionMode="multiple"
    virtualized={scroll} style={scroll ? { height: 160 } : undefined}
    selectedKeys={['First', 'Pressed']} filter={filter()}
    onSelectionChange={event => selected.set(event.triggerKey)}
    dropRule={({ targetKey }) => {
      if (host.params.redirect) {
        plans.set(plans() + 1);
        return { label: 'Into folder', landing: { targetKey: 'First', position: 'inside' } };
      }
      return targetKey === 'Blocked' ? { denied: 'Refused' } : { label: scroll ? 'Move onto ' + targetKey : 'Move here' };
    }}
    onMove={event => moved.set([id, event.keys.join(','), event.targetKey, event.position].join(':'))} />;
  return <View onTouchEndCapture={host.params.trace ? traceRelease : undefined}
    style={{ flex: 1, padding: 40, backgroundColor: theme.color('bg-base') }}>
    <OcText testID="move-result">{moved()}</OcText>
    {!!host.params.redirect && <OcText testID="plan-calls">{String(plans())}</OcText>}
    {!!host.params.click && <OcText testID="last-selection">{selected()}</OcText>}
    <useTreeDragHints.Provider value={hints}>
      {tree('source')}{!scroll && tree('other')}
    </useTreeDragHints.Provider>
  </View>;
}

function TreeTestApp() {
  if (host.params.drag) return <DragTrees />;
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
