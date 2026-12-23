import { computed, linkedSignal, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcCheckbox } from '../../components/base/OcCheckbox';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { OcSelect } from '../../components/standard/OcSelect';
import { OcTree } from '../../components/standard/OcTree';
import type { OcTreeApi } from '../../components/standard/OcTree';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { CARD_BLOCK_TYPES } from '../card-properties/types';
import type { DesignerProjection, DesignerIntent, DialogOpener, InstanceSummary, LayerOperation } from './designerPorts';
import { availableParents, instanceTree, layerDropRule, layerTree } from './layerModel';
import { BLUEPRINT_CARD_ID } from './gridModel';
import type { CardFace } from './gridModel';

interface LayersProps {
  state: DesignerProjection;
  frozen: boolean;
  flip(face: CardFace): void;
  send(intent: DesignerIntent): void;
  open: DialogOpener;
  registerTree(kind: 'instance' | 'block', api: OcTreeApi): void;
}

function InstanceSettings(props: { active: InstanceSummary; state: DesignerProjection; send(intent: DesignerIntent): void }) {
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
      <OcButton size="sm" icon="mdiNumeric2BoxMultipleOutline" testID="cde-duplicate"
        accessibilityLabel={t('cardDesigner.dataTable.duplicateInstance')}
        onPress={() => props.send({ type: 'instance', id: id(), action: 'duplicate' })} />
      <OcButton size="sm" icon="mdiTrashCanOutline" testID="cde-delete"
        accessibilityLabel={t('cardDesigner.dataTable.deleteInstance')}
        onPress={() => props.send({ type: 'instance', id: id(), action: 'delete' })} />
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
  const theme = useOcTheme();
  const filter = signal('');
  const face = computed(() => props.state.face);
  const expanded = linkedSignal<readonly string[]>(() => { void face(); return []; });
  const layers = computed(() => layerTree(props.state.layers, props.frozen));
  const cards = computed(() => instanceTree(props.state.instances, props.frozen));
  const rule = computed(() => layerDropRule(props.state.layers));
  const active = computed(() => props.state.instances.find(item => item.id === props.state.cardId));
  let instances: OcTreeApi | undefined;
  let blocks: OcTreeApi | undefined;
  const addOptions = () => CARD_BLOCK_TYPES.map(value => ({ value, label: t('cardDesigner.blockNames.' + value) }));
  const blockAction = (key: string, action: string) => {
    if (props.frozen) return;
    const blockType = CARD_BLOCK_TYPES.find(type => type === action);
    if (blockType) return props.send({ type: 'addBlock', blockType, parentId: key });
    if (action === 'rename') return blocks?.beginRename(key);
    if (action === 'customBlock') return props.open('customBlock', key);
    props.send({ type: 'layer', ids: [key], action: action as LayerOperation });
  };
  return <View testID="cde-left" style={{ width: 230, padding: 8, gap: 5, backgroundColor: theme.color('bg-surface') }}>
    <View style={{ flexDirection: 'row', gap: 4 }}>
      {(['front', 'back'] as const).map(face =>
        <OcButton size="sm" style={{ flex: 1 }} testID={'cde-' + face} label={t('cardDesigner.info.' + face)}
          active={props.state.face === face} onPress={() => props.flip(face)} />)}
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <OcFieldInput size="sm" testID="cde-search" placeholder={t('cardDesigner.panels.cardTree')} style={{ flex: 1 }}
        value={filter()} onChange={v => filter.set(v)} />
      <OcButton size="sm" testID="cde-add-card" label="+" accessibilityLabel={t('cardDesigner.dataTable.addInstance')}
        disabled={props.frozen} onPress={() => props.send({ type: 'addInstance' })} />
      <OcButton size="sm" testID="cde-combine" label="×" accessibilityLabel={t('cardDesigner.combination.open')}
        disabled={props.frozen} onPress={() => props.open('combination')} />
    </View>
    <OcTree testID="cde-instances" data={cards()} virtualized role="listbox" style={{ flex: 1, minHeight: 70 }}
      selectedKeys={[props.state.cardId || BLUEPRINT_CARD_ID]} scrollToSelection filter={filter()}
      onClearFilter={() => filter.set('')} registerApi={api => { instances = api; props.registerTree('instance', api); }}
      onSelectionChange={e => props.send({ type: 'selectCard', cardId: e.triggerKey })}
      onRenameCommit={e => props.send({ type: 'rename', target: 'instance', id: e.key, name: e.name })}
      onAction={({ key, actionKey }) => {
        if (actionKey === 'rename') instances?.beginRename(key);
        if (actionKey === 'duplicate' || actionKey === 'delete') props.send({ type: 'instance', id: key, action: actionKey });
      }} />
    <Each of={!props.frozen && active() ? [active()!] : []} key={item => item.id}>{item =>
      <InstanceSettings state={props.state} active={item()} send={props.send} />
    }</Each>
    <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
      <OcText bold size="sm">{t('cardDesigner.panels.structureTree')}</OcText>
      <OcSelect size="sm" testID="cde-add-block" style={{ flex: 1 }} disabled={props.frozen}
        placeholder={t('cardDesigner.blockActions.addRoot')} options={addOptions()} onCommit={value => {
          const blockType = CARD_BLOCK_TYPES.find(type => type === value);
          if (blockType) props.send({ type: 'addBlock', blockType });
        }} />
    </View>
    <OcTree testID="cde-layers" data={layers()} virtualized style={{ flex: 1.5, minHeight: 70 }}
      scrollToSelection selectionMode="multiple" selectedKeys={props.state.selected} expandedKeys={expanded()}
      registerApi={api => { blocks = api; props.registerTree('block', api); }}
      onExpansionChange={e => expanded.set(e.expanded ? [...expanded(), e.key] : expanded().filter(id => id !== e.key))}
      onSelectionChange={e => props.send({ type: 'selectBlocks', ids: e.selectedKeys })}
      onRenameCommit={e => props.send({ type: 'rename', target: 'block', id: e.key, name: e.name })}
      onAction={e => blockAction(e.key, e.actionKey)} actionVisibility="always"
      dropRule={rule()} onMove={move => props.send({ type: 'moveBlocks', move })} />
  </View>;
}
