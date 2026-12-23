import { signal, View } from 'nsh';
import { OcButton } from '../../../components/base/OcButton';
import { OcCheckbox } from '../../../components/base/OcCheckbox';
import { OcEmpty } from '../../../components/base/OcEmpty';
import { OcFieldInput } from '../../../components/base/OcFieldInput';
import { OcSwitch } from '../../../components/base/OcSwitch';
import { OcText } from '../../../components/base/OcText';
import { OcDialog } from '../../../components/standard/OcDialog';
import { useOcTheme } from '../../../theme/ThemeProvider';
import type {
  CardCombinationPort,
  CombinationCard,
  DesignerInstanceProjection,
} from './ports';
import {
  countCombinations,
  instanceDisplayName,
  listCombinations,
  MAX_COMBINATIONS,
  splitCombinationNames,
} from './ports';

interface ColumnState {
  key: number;
  selected: string[];
  query: string;
}

export function CardCombinationDialog(props: {
  port: CardCombinationPort;
  onClose: () => void;
}) {
  const theme = useOcTheme();
  let columnSeq = 2;
  let draftSeq = 0;
  const knownIds = new Set(props.port.instances.map((instance) => instance.id));
  const columns = signal<ColumnState[]>([
    {
      key: 1,
      selected: (props.port.initialCards ?? []).filter((id) => knownIds.has(id)),
      query: '',
    },
    { key: 2, selected: [], query: '' },
  ]);
  const drafts = signal<CombinationCard[]>([]);
  const excludeFromExport = signal(true);

  const allCards = (): CombinationCard[] => {
    const plain = props.port.instances
      .filter((instance) => !(instance.extends?.length))
      .map((instance) => ({ id: instance.id, name: instanceDisplayName(instance) }));
    const inheriting = props.port.instances
      .filter((instance) => instance.extends?.length)
      .map((instance) => ({ id: instance.id, name: instanceDisplayName(instance) }));
    return [...plain, ...drafts(), ...inheriting];
  };

  const selectedColumns = () => columns().map((column) => column.selected);

  const combos = () => {
    const lookup: DesignerInstanceProjection[] = [
      ...props.port.instances,
      ...drafts().map((draft) => ({ id: draft.id, name: draft.name })),
    ];
    return listCombinations(lookup, selectedColumns());
  };

  const newCount = () => combos().filter((item) => !item.exists).length;
  const totalCount = () => countCombinations(selectedColumns());

  const updateColumn = (key: number, patch: Partial<ColumnState>) => {
    columns.set(columns().map((column) => (
      column.key === key ? { ...column, ...patch } : column
    )));
  };

  const toggle = (columnKey: number, id: string, checked: boolean) => {
    const column = columns().find((item) => item.key === columnKey);
    if (!column) return;
    const selected = checked
      ? [...column.selected, id]
      : column.selected.filter((item) => item !== id);
    updateColumn(columnKey, { selected });
  };

  const usedElsewhere = (id: string, columnKey: number) =>
    columns().some((column) => column.key !== columnKey && column.selected.includes(id));

  const cardsForColumn = (column: ColumnState): CombinationCard[] => {
    const query = column.query.trim();
    const all = allCards();
    if (!query) return all;
    const names = splitCombinationNames(query);
    const lower = query.toLowerCase();
    return all.filter((card) =>
      names.includes(card.name) || card.name.toLowerCase().includes(lower));
  };

  const namesToCreate = (column: ColumnState): string[] => {
    const existing = new Set(allCards().map((card) => card.name));
    return splitCombinationNames(column.query).filter((name) => !existing.has(name));
  };

  const createLabel = (column: ColumnState): string => {
    const names = namesToCreate(column);
    return names.length === 1 ? `新建「${names[0]}」` : `新建 ${names.length} 张`;
  };

  const createCards = (columnKey: number) => {
    const column = columns().find((item) => item.key === columnKey);
    if (!column) return;
    const names = namesToCreate(column);
    if (names.length === 0) return;
    const created = names.map((name) => ({
      id: props.port.createCardId?.() ?? `draft-${++draftSeq}`,
      name,
    }));
    drafts.set([...drafts(), ...created]);
    updateColumn(columnKey, {
      selected: [...column.selected, ...created.map((card) => card.id)],
      query: '',
    });
  };

  const addColumn = () => {
    columns.set([...columns(), { key: ++columnSeq, selected: [], query: '' }]);
  };

  const removeColumn = (key: number) => {
    if (columns().length <= 1) return;
    columns.set(columns().filter((column) => column.key !== key));
  };

  const submit = () => {
    if (totalCount() > MAX_COMBINATIONS || !newCount()) return;
    const cards = new Map(allCards().map(card => [card.id, card]));
    props.port.onSubmit({
      columns: selectedColumns().map(column => column.map(id => cards.get(id)!)),
      excludeFromExport: excludeFromExport(),
    });
    props.onClose();
  };

  const columnView = (column: ColumnState, index: number) => (
    <View style={{
      flex: 1, minWidth: 0, flexDirection: 'column', gap: theme.number('space-xs'),
      borderWidth: 1, borderColor: theme.color('border-muted'),
      borderRadius: theme.number('radius-control'), padding: theme.number('space-sm'),
    }}>
      <View style={{
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <OcText size="sm" tone="muted">{`列 ${index + 1}`}</OcText>
        {columns().length > 1 ? (
          <OcButton variant="ghost" icon="mdiClose" iconOnly accessibilityLabel="移除这一列"
            onPress={() => removeColumn(column.key)} />
        ) : null}
      </View>
      <OcFieldInput value={column.query} accessibilityLabel="筛选或新建卡牌"
        placeholder="筛选或新建卡牌" fullWidth
        onChange={(value) => updateColumn(column.key, { query: value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter') createCards(column.key);
        }} />
      <OcButton variant="soft" disabled={namesToCreate(column).length === 0}
        label={createLabel(column)} onPress={() => createCards(column.key)} />
      <View style={{ flexDirection: 'column', gap: theme.number('space-2xs') }}>
        {cardsForColumn(column).map((card) => (
          <OcCheckbox checked={column.selected.includes(card.id)}
            disabled={usedElsewhere(card.id, column.key)} label={card.name}
            accessibilityLabel={`${card.name}（列 ${index + 1}）`}
            onChange={(checked) => toggle(column.key, card.id, checked)} />
        ))}
      </View>
      <OcText size="xs" tone="muted">{`已选 ${column.selected.length} 张`}</OcText>
    </View>
  );

  return (
    <OcDialog open title="生成组合" onRequestClose={props.onClose}
      footerStart={
        <OcSwitch label="用来组合的卡牌不参与导出" checked={excludeFromExport()}
          onChange={(checked) => excludeFromExport.set(checked)} />
      }
      footer={
        <View style={{
          flexDirection: 'row', gap: theme.number('space-sm'), alignItems: 'center',
        }}>
          <OcButton variant="ghost" label="取消" onPress={props.onClose} />
          <OcButton variant="solid"
            disabled={newCount() === 0 || totalCount() > MAX_COMBINATIONS}
            label={`生成 ${newCount()} 张`} onPress={submit} />
        </View>
      }>
      <View style={{ flexDirection: 'column', gap: theme.number('space-md') }}>
        <View style={{
          flexDirection: 'row', gap: theme.number('space-sm'), alignItems: 'flex-start',
        }}>
          {columns().map((column, index) => columnView(column, index))}
        </View>
        <OcButton variant="ghost" icon="mdiPlus" label="再乘一列" onPress={addColumn} />
        <View style={{
          flexDirection: 'column', gap: theme.number('space-xs'),
          backgroundColor: theme.color('bg-raised'),
          borderWidth: 1, borderColor: theme.color('border-muted'),
          borderRadius: theme.number('radius-control'), padding: theme.number('space-sm'),
        }}>
          <OcText bold>{`${totalCount()} 张卡牌`}</OcText>
          {totalCount() > MAX_COMBINATIONS ? (
            <OcText tone="warning">{`超过 ${MAX_COMBINATIONS} 张，请减少一些`}</OcText>
          ) : combos().length === 0 ? (
            <OcEmpty label="在左边至少两列里勾选卡牌" />
          ) : combos().map((item) => (
            <View style={{
              flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
            }}>
              <OcText>{item.name}</OcText>
              {item.exists ? <OcText size="xs" tone="muted">已有</OcText> : null}
            </View>
          ))}
        </View>
      </View>
    </OcDialog>
  );
}
