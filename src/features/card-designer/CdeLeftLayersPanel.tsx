import { computed, linkedSignal, signal, View } from 'nsh';
import type { KeyEvent } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcCheckbox } from '../../components/base/OcCheckbox';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { OcSelect } from '../../components/standard/OcSelect';
import { OcTree } from '../../components/standard/OcTree';
import type { OcTreeApi } from '../../components/standard/OcTree';
import { t } from '../../foundation/i18n';
import { OcCard } from '../../components/standard/OcCard';
import type { OcNodeActionEvent } from '../../components/standard/ocNode';
import type { DesignerProjection, DesignerIntent, InstanceSummary, DialogOpener } from './designerPorts';
import { availableParents } from './layerModel';
import { inheritFromMenu, instanceDrop, instanceSelection, instanceTree } from './instanceTree';
import { BLUEPRINT_CARD_ID } from './gridModel';

interface LayersProps {
  state: DesignerProjection;
  frozen: boolean;
  send(intent: DesignerIntent): void;
  registerTree(api: OcTreeApi): void;
  shortcut?: (event: KeyEvent) => void;
  open?: DialogOpener;
}

export function InstanceSettings(props: { active: InstanceSummary; state: DesignerProjection; send(intent: DesignerIntent): void }) {
  const id = () => props.active.id;
  const storedAmount = computed(() => props.active.amount);
  const amount = linkedSignal(() => String(storedAmount()));
  const saveAmount = () => {
    const next = Number(amount());
    if (Number.isSafeInteger(next) && next > 0 && next !== props.active.amount) {
      props.send({ type: 'amount', id: id(), amount: next });
    } else amount.set(String(props.active.amount));
  };
  const parents = () => props.active.extends ?? [];
  const update = (next: string[]) => props.send({ type: 'extends', id: id(), parents: next });
  const options = computed(() => availableParents(props.state.instances, props.active));
  const promote = (index: number) => {
    if (index <= 0) return;
    const next = [...parents()];
    [next[index], next[index - 1]] = [next[index - 1], next[index]];
    update(next);
  };
  return <View style={{ gap: 4 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <OcText size="sm">×</OcText>
      <OcFieldInput size="sm" testID="cde-amount" value={amount()} style={{ width: 52 }}
        onChange={v => amount.set(v)} onBlur={saveAmount} onSubmit={saveAmount} />
    </View>
    <OcCheckbox testID="cde-exclude" label={t('cardDesigner.inheritance.excludeFromExport')}
      checked={props.active.excludeFromExport}
      onChange={exclude => props.send({ type: 'excludeFromExport', id: id(), exclude })} />
    <OcSelect size="sm" fullWidth testID="cde-extends" placeholder={t('cardDesigner.inheritance.add')}
      disabled={!options().length} options={options()} onCommit={parent => update([...parents(), parent])} />
    <Each of={parents()} key={parent => parent}>{(parent, i) =>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <OcText truncate size="sm" style={{ flex: 1 }}>
          {props.state.instances.find(item => item.id === parent())?.name ?? parent()}
        </OcText>
        <OcButton size="sm" label="↑" disabled={!i()} onPress={() => promote(i())} />
        <OcButton size="sm" label="×" testID={'cde-detach:' + parent()} accessibilityLabel={t('cardDesigner.inheritance.remove')}
          onPress={() => update(parents().filter(key => key !== parent()))} />
      </View>
    }</Each>
  </View>;
}

export function CdeLeftLayersPanel(props: LayersProps) {
  const filter = signal('');
  const expanded = signal<readonly string[]>([BLUEPRINT_CARD_ID]);
  const cards = computed(() => instanceTree(props.state.instances, props.frozen));
  const selected = () => props.state.selectedCardKeys ?? [props.state.cardId || BLUEPRINT_CARD_ID];
  const active = () => selected()[0];
  let instances: OcTreeApi | undefined;
  let clearFilter: (() => void) | undefined;
  const select = (keys: string[]) => props.send({ type: 'selectCard', cardId: keys[0] ?? BLUEPRINT_CARD_ID, keys });
  const apply = (intent: DesignerIntent) => {
    if (intent.type === 'inherit') expanded.set([...new Set([...expanded(), ...intent.changes.map(c => c.id)])]);
    props.send(intent);
  };
  const action = ({ key, actionKey, source }: OcNodeActionEvent) => {
    if (props.frozen) return;
    const link = cards().links.get(key);
    if (link) {
      const parents = link.instance.extends?.filter(id => id !== link.parent.id) ?? [];
      return props.send({ type: 'extends', id: link.instance.id, parents });
    }
    const targets = selected().includes(key) ? selected() : [key];
    if (actionKey === 'toggle-export') {
      const card = props.state.instances.find(c => c.id === key);
      if (card) props.send({ type: 'excludeFromExport', id: key, ids: targets, exclude: !card.excludeFromExport });
      return;
    }
    const ids = source === 'context' ? targets : [key];
    if (source !== 'context' || !selected().includes(key)) select([key]);
    if (actionKey === 'rename') return instances?.beginRename(key);
    if (actionKey === 'duplicate' || actionKey === 'delete') return props.send({ type: 'instance', id: key, ids, action: actionKey });
    if (actionKey === 'combine') return props.open?.('combination');
    if (actionKey === 'create-inheriting') {
      const parents = props.state.instances.filter(card => ids.includes(card.id)).map(card => card.id);
      return props.send({ type: 'addInstance', parents });
    }
    const changes = inheritFromMenu(cards(), ids, actionKey);
    if (changes.length) apply({ type: 'inherit', changes });
  };
  const actions = () => props.frozen ? [] : [
    { key: 'add', icon: 'mdiPlus', title: t('cardDesigner.dataTable.addInstance'), testID: 'cde-add-card' },
    { key: 'duplicate', icon: 'mdiNumeric2BoxMultipleOutline', title: t('cardDesigner.dataTable.duplicateInstance'),
      testID: 'cde-duplicate', disabled: !active() || active() === BLUEPRINT_CARD_ID },
    { key: 'delete', icon: 'mdiTrashCanOutline', title: t('cardDesigner.dataTable.deleteInstance'),
      testID: 'cde-delete', disabled: !active() || active() === BLUEPRINT_CARD_ID },
  ];
  return <View testID="cde-left" style={{ flex: 1, minHeight: 0 }}>
    <OcCard fill variant="glass" testID="cde-card-tree-panel" title={t('cardDesigner.panels.cardTree')}
      actions={actions()} filterable onFilter={filter.set} registerClearFilter={clear => { clearFilter = clear; }}
      onAction={({ key }) => {
        if (key === 'add') props.send({ type: 'addInstance' });
        else if (key === 'duplicate' || key === 'delete') props.send({ type: 'instance', id: active(), ids: selected(), action: key });
      }}>
      <View style={{ flex: 1, minHeight: 0 }} onKeyDown={event => props.shortcut?.(event)}>
        <OcTree testID="cde-instances" data={cards()} virtualized fill role="listbox" tabNavigation="none"
          selectedKeys={selected()} selectionMode="multiple" scrollToSelection filter={filter()}
          expandedKeys={expanded()} onExpansionSync={event => expanded.set(event.expandedKeys)}
          onExpansionChange={({ key, expanded: open }) => expanded.set(open ? [...expanded(), key] : expanded().filter(k => k !== key))}
          onClearFilter={() => clearFilter?.()} registerApi={api => { instances = api; props.registerTree(api); }}
          onSelectionChange={e => select(instanceSelection(cards(), e))} onAction={action}
          onRenameCommit={({ key, name }) => {
            if (name.trim() && name.trim() !== cards().items.get(key)?.renameValue) {
              props.send({ type: 'rename', target: 'instance', id: key, name: name.trim() });
            }
          }}
          dropRule={move => instanceDrop(cards(), move)}
          onMove={move => {
            const plan = instanceDrop(cards(), move);
            if (plan && 'intent' in plan) apply(plan.intent);
          }} />
      </View>
    </OcCard>
  </View>;
}
