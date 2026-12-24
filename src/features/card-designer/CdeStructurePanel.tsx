import { computed, linkedSignal, signal, View } from 'nsh';
import type { KeyEvent } from 'nsh';
import { OcCard } from '../../components/standard/OcCard';
import { OcTree } from '../../components/standard/OcTree';
import type { OcTreeApi } from '../../components/standard/OcTree';
import { t } from '../../foundation/i18n';
import { CARD_BLOCK_TYPES } from '../card-properties/types';
import type { DesignerIntent, DesignerProjection, DialogOpener, LayerOperation } from './designerPorts';
import { layerDropRule, layerTree } from './layerModel';

export function CdeStructurePanel(props: {
  state: DesignerProjection;
  frozen: boolean;
  scrollToSelection?: boolean;
  selectionBehavior?: 'none' | 'expand' | 'expand-exclusive';
  send(intent: DesignerIntent): void;
  open: DialogOpener;
  registerTree(api: OcTreeApi): void;
  shortcut?: (event: KeyEvent) => void;
}) {
  const expanded = linkedSignal<readonly string[]>(() => { void props.state.face; return []; });
  const layers = computed(() => layerTree(props.state.layers, props.frozen));
  const rule = computed(() => layerDropRule(props.state.layers));
  let tree: OcTreeApi | undefined;
  let clearFilter: (() => void) | undefined;
  const blockAction = (key: string, action: string) => {
    if (props.frozen) return;
    if (action === 'delete' && selected().includes(key)) return props.send({ type: 'layer', ids: selected(), action });
    props.send({ type: 'selectBlocks', ids: [key] });
    const blockType = CARD_BLOCK_TYPES.find(type => type === action);
    if (blockType) return props.send({ type: 'addBlock', blockType, parentId: key });
    if (action === 'rename') return tree?.beginRename(key);
    if (action === 'customBlock') return props.open('customBlock', key);
    props.send({ type: 'layer', ids: [key], action: action as LayerOperation });
  };
  const selected = () => props.state.selected;
  const filter = signal('');
  const actions = () => props.frozen ? [] : [
    { key: 'add', icon: 'mdiPlus', title: t('cardDesigner.blockActions.addRoot'), testID: 'cde-add-block',
      children: CARD_BLOCK_TYPES.map(key => ({ key, title: t('cardDesigner.blockNames.' + key) })) },
    { key: 'duplicate', icon: 'mdiNumeric2BoxMultipleOutline', title: t('cardDesigner.blockActions.duplicateSelected'),
      disabled: !selected().length, testID: 'cde-copy-block' },
    { key: 'delete', icon: 'mdiTrashCanOutline', title: t('cardDesigner.blockActions.deleteSelected'),
      disabled: !selected().length, testID: 'cde-delete-block' },
  ];
  const toggle = (key: string, open: boolean) => expanded.set(open ? [...expanded(), key] : expanded().filter(id => id !== key));
  return <OcCard fill variant="glass" testID="cde-structure-panel" title={t('cardDesigner.panels.structureTree')}
    actions={actions()} filterable onFilter={filter.set} registerClearFilter={clear => { clearFilter = clear; }}
    onAction={({ key }) => {
      const blockType = CARD_BLOCK_TYPES.find(type => type === key);
      if (blockType) props.send({ type: 'addBlock', blockType });
      else if (key === 'duplicate') props.send({ type: 'layer', ids: selected().slice(0, 1), action: key });
      else if (key === 'delete') props.send({ type: 'layer', ids: selected(), action: key });
    }}>
    <View style={{ flex: 1, minHeight: 0 }} onKeyDown={event => props.shortcut?.(event)}>
      <OcTree testID="cde-layers" data={layers()} virtualized fill tabNavigation="none" activationMode="double-click"
        scrollToSelection={props.scrollToSelection ?? true} selectionMode="multiple"
        selectedKeys={props.state.selected} expandedKeys={expanded()} filter={filter()}
        onClearFilter={() => clearFilter?.()} selectionExpansionMode={props.selectionBehavior ?? 'expand-exclusive'}
        registerApi={api => { tree = api; props.registerTree(api); }}
        onExpansionChange={event => toggle(event.key, event.expanded)}
        onExpansionSync={event => expanded.set(event.expandedKeys)}
        onNodeActivate={({ key }) => {
          if (!props.state.comparison && layers().children.get(key)?.length) toggle(key, !expanded().includes(key));
        }}
        onSelectionChange={event => props.send({ type: 'selectBlocks', ids: event.selectedKeys })}
        onRenameCommit={event => props.send({ type: 'rename', target: 'block', id: event.key, name: event.name })}
        onAction={event => blockAction(event.key, event.actionKey)}
        dropRule={rule()} onMove={move => props.send({ type: 'moveBlocks', move })} />
    </View>
  </OcCard>;
}
