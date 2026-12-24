import { mount, signal, Text, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { CardDesignEditor } from './CardDesignEditor';
import type { CardDesignerPorts, DesignerApi, DesignerProjection, ViewportSlotProps } from './designerPorts';
import { BLUEPRINT_CARD_ID } from './gridModel';
import type { GridRow } from './gridModel';

function Stage(props: ViewportSlotProps) {
  return <View style={{ flex: 1, justifyContent: 'center', pointerEvents: 'none' }}>
    <Text testID={props.miniature ? 'stage-preview' : 'stage-' + props.side}>
      {props.miniature ? props.options.background : props.face + ':' + props.options.zoom + ':' + props.options.background}
    </Text>
    {!props.miniature && <Text testID="flags">{String(props.options.snapping)}</Text>}
  </View>;
}

function TestApp() {
  let api: DesignerApi | null = null;
  const last = signal('');
  const rows = signal<GridRow[]>([
    { kind: 'face-header', face: 'front', label: 'Front' },
    { kind: 'block-header', blockId: 'title', label: 'Title' },
    { kind: 'field-row', blockId: 'title', fieldKey: 'text', control: 'string', label: 'Title' },
    { kind: 'face-header', face: 'back', label: 'Back' },
    { kind: 'block-header', blockId: 'other', label: 'Other' },
    { kind: 'field-row', blockId: 'other', fieldKey: 'name', control: 'string', label: 'Name' },
  ]);
  const state = signal<DesignerProjection>({
    rev: '12', title: 'Arcana', widthMm: 63, heightMm: 88, face: 'front', cardId: 'b',
    instances: [{ id: 'a', name: 'Sun', amount: 1 }, { id: 'b', name: 'Moon', amount: 3, extends: ['a'] }],
    layers: [
      { id: 'group', label: 'Group', type: 'simple-container-block' },
      { id: 'title', label: 'Title', type: 'text-block', parentId: 'group' },
    ],
    selected: ['group'],
    issues: [{ id: '1', severity: 'warning', message: 'Missing binding', cell: { cardId: 'b', blockId: 'title', fieldKey: 'text' } }],
  });
  const ports: CardDesignerPorts = {
    read: state, viewport: Stage, prepareDialog: kind => { last.set(kind); return null; },
    dispatch(intent) {
      last.set(intent.type);
      if (intent.type === 'flip') state.set({ ...state(), face: intent.face });
      if (intent.type === 'selectCard') state.set({ ...state(), cardId: intent.cardId, selectedCardKeys: intent.keys });
      if (intent.type === 'selectBlocks') state.set({ ...state(), selected: intent.ids });
    },
    inspector: () => ({ fields: [], onIntent() {} }),
    grid: {
      columns: () => [{ cardId: BLUEPRINT_CARD_ID, label: 'Master' }, { cardId: 'b', label: 'Moon' }],
      rows,
      rowChoices: row => row.kind === 'face-header' && row.face === 'front' ? [{ key: 'group', label: 'Group' }] : [],
      configureRow(row, key) {
        last.set(row.kind + ':' + key);
        if (row.kind === 'block-header' && key === 'remove') {
          rows.update(list => list.filter(item => item.kind === 'face-header' || item.blockId !== row.blockId));
        }
      },
      readCell: () => ({ value: 'Hello', origin: 'blueprint' }), dispatch(intent) { last.set(intent.type); },
    },
  };
  return <View style={{ flex: 1 }}>
    <View style={{ flexDirection: 'row' }}>
      <OcButton label="Compare" onPress={() => state.set({ ...state(), comparison: { before: '123abc', after: '456def' } })} />
      <OcButton label="Wipe left" onPress={() => api?.shortcut('canvas', 'a')} />
      <Text testID="last">{last()}</Text>
    </View>
    <CardDesignEditor ports={ports} registerApi={next => { api = next; }} />
  </View>;
}
mount(TestApp);
