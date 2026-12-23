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
import { useOcTheme } from '../../theme/ThemeProvider';
import type { DesignerProjection, DesignerIntent, InstanceSummary, DialogOpener } from './designerPorts';
import { availableParents, instanceTree } from './layerModel';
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
  const theme = useOcTheme();
  const filter = signal('');
  const search = signal(false);
  const cards = computed(() => instanceTree(props.state.instances, props.frozen));
  const active = computed(() => props.state.instances.find(item => item.id === props.state.cardId));
  let instances: OcTreeApi | undefined;
  return <View testID="cde-left" style={{ flex: 1, minHeight: 0 }}>
    <View testID="cde-card-tree-panel" style={{ flex: 1, minHeight: 150, borderRadius: 10,
      backgroundColor: theme.color('bg-surface'), boxShadow: theme.token('shadow-lg'), overflow: 'hidden' }}>
      <View style={{ height: 29, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 2,
        borderBottomWidth: 1, borderColor: theme.color('border-default') }}>
        <OcText style={{ flex: 1 }}>{t('cardDesigner.panels.cardTree')}</OcText>
        <OcButton size="sm" iconOnly icon="mdiMagnify" active={search()} accessibilityLabel={t('cardDesigner.combination.search')}
          onPress={() => { search.set(!search()); filter.set(''); }} />
        <OcButton size="sm" iconOnly icon="mdiPlus" testID="cde-add-card"
          accessibilityLabel={t('cardDesigner.dataTable.addInstance')} disabled={props.frozen}
          onPress={() => props.send({ type: 'addInstance' })} />
        {!props.frozen && <OcButton size="sm" iconOnly icon="mdiContentCopy" testID="cde-duplicate"
          accessibilityLabel={t('cardDesigner.dataTable.duplicateInstance')} disabled={!active()}
          onPress={() => props.send({ type: 'instance', id: props.state.cardId, action: 'duplicate' })} />}
        <OcButton size="sm" iconOnly icon="mdiDeleteOutline" testID="cde-delete"
          accessibilityLabel={t('cardDesigner.dataTable.deleteInstance')}
          disabled={props.frozen || !props.state.cardId || props.state.cardId === BLUEPRINT_CARD_ID}
          onPress={() => props.send({ type: 'instance', id: props.state.cardId, action: 'delete' })} />
      </View>
      {search() && <OcFieldInput size="sm" fullWidth value={filter()} onChange={filter.set} />}
      <View focusable style={{ flex: 1, minHeight: 0, padding: 8 }} onKeyDown={event => props.shortcut?.(event)}>
        <OcTree testID="cde-instances" data={cards()} virtualized role="listbox" style={{ flex: 1 }}
          selectedKeys={[props.state.cardId || BLUEPRINT_CARD_ID]} scrollToSelection filter={filter()}
          onClearFilter={() => filter.set('')} registerApi={api => { instances = api; props.registerTree(api); }}
          onSelectionChange={e => props.send({ type: 'selectCard', cardId: e.triggerKey })}
          onRenameCommit={e => props.send({ type: 'rename', target: 'instance', id: e.key, name: e.name })}
          onAction={({ key, actionKey }) => {
            if (actionKey === 'rename') instances?.beginRename(key);
            if (actionKey === 'duplicate' || actionKey === 'delete') props.send({ type: 'instance', id: key, action: actionKey });
          }} />
      </View>
    </View>
  </View>;
}
