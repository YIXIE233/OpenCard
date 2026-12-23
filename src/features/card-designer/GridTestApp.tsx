import { mount, signal, Text, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcTransposedGrid } from './OcTransposedGrid';
import { BLUEPRINT_CARD_ID } from './gridModel';
import type { CellProjection, GridApi, GridPorts, GridRow } from './gridModel';

function GridTestApp() {
  const result = signal('');
  let api: GridApi | null = null;
  const columns = Array.from({ length: 100 }, (_, index) => ({
    cardId: index ? 'c' + index : BLUEPRINT_CARD_ID, label: index ? 'Card ' + index : 'Master', width: 135 + index % 3,
  }));
  const rows: GridRow[] = [
    { kind: 'face-header', label: 'Face', face: 'front' },
    { kind: 'block-header', blockId: 'a', label: 'Artwork' },
    { kind: 'field-row', fieldKey: 'f2', blockId: 'a', label: 'Title', control: 'string' },
    { kind: 'field-row', fieldKey: 'f3', blockId: 'a', label: 'Price', control: 'number' },
    { kind: 'field-row', fieldKey: 'f4', blockId: 'a', label: 'Show', control: 'boolean' },
    { kind: 'field-row', fieldKey: 'f5', blockId: 'a', label: 'Ink', control: 'color' },
    { kind: 'field-row', fieldKey: 'f6', blockId: 'a', label: 'Notes', control: 'richText' },
  ];
  while (rows.length < 200) rows.push({
    kind: 'field-row', fieldKey: 'f' + rows.length, blockId: 'a', label: 'Name ' + rows.length,
    control: 'string', multiline: rows.length === 7,
  });
  const own = signal<CellProjection>({ origin: 'overridden', value: 'Own' });
  const ports: GridPorts = {
    columns: () => columns, rows: () => rows,
    readCell(cell) {
      if (cell.cardId === 'c2' && cell.fieldKey === 'f2') return own();
      return {
        value: cell.fieldKey === 'f4' ? 'true' : cell.fieldKey === 'f5' ? '#112233' : cell.fieldKey,
        origin: cell.cardId === BLUEPRINT_CARD_ID ? 'blueprint' : 'inherited',
        readonly: cell.cardId === 'c3',
      };
    },
    dispatch(intent) {
      if (intent.type === 'reset') own.set({ value: 'f2', origin: 'inherited' });
      result.set(intent.type + ('cell' in intent ? ':' + intent.cell.cardId + ':' + intent.cell.fieldKey : '')
        + (intent.type === 'write' ? ':' + intent.value : ''));
    },
  };
  return <View style={{ flex: 1 }}>
    <View style={{ flexDirection: 'row' }}>
      <OcButton label="End" onPress={() => api?.revealCell('c99', 'a', 'f199')} />
      <OcButton label="Home" onPress={() => api?.revealCell('c1', 'a', 'f2')} />
      <OcButton label="Missing" onPress={() => result.set(String(api?.revealCell('c1', 'a', 'missing')))} />
      <Text testID="result">{result()}</Text>
    </View>
    <OcTransposedGrid ports={ports} registerApi={value => { api = value; }} />
  </View>;
}
mount(GridTestApp);
