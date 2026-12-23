import { computed, linkedSignal, signal, View } from 'nsh';
import type { KeyEvent } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcSelect } from '../../components/standard/OcSelect';
import { OcText } from '../../components/base/OcText';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcTree } from '../../components/standard/OcTree';
import type { OcTreeApi } from '../../components/standard/OcTree';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { CARD_BLOCK_TYPES } from '../card-properties/types';
import type { DesignerIntent, DesignerProjection, DialogOpener, LayerOperation } from './designerPorts';
import { layerDropRule, layerTree } from './layerModel';

export function CdeStructurePanel(props: {
  state: DesignerProjection;
  frozen: boolean;
  scrollToSelection?: boolean;
  send(intent: DesignerIntent): void;
  open: DialogOpener;
  registerTree(api: OcTreeApi): void;
  shortcut?: (event: KeyEvent) => void;
}) {
  const theme = useOcTheme();
  const expanded = linkedSignal<readonly string[]>(() => { void props.state.face; return []; });
  const layers = computed(() => layerTree(props.state.layers, props.frozen));
  const rule = computed(() => layerDropRule(props.state.layers));
  let tree: OcTreeApi | undefined;
  const addOptions = () => CARD_BLOCK_TYPES.map(value => ({
    value,
    label: t('cardDesigner.blockNames.' + value),
  }));
  const blockAction = (key: string, action: string) => {
    if (props.frozen) return;
    const blockType = CARD_BLOCK_TYPES.find(type => type === action);
    if (blockType) return props.send({ type: 'addBlock', blockType, parentId: key });
    if (action === 'rename') return tree?.beginRename(key);
    if (action === 'customBlock') return props.open('customBlock', key);
    props.send({ type: 'layer', ids: [key], action: action as LayerOperation });
  };
  const selected = () => props.state.selected;
  const filter = signal(''), search = signal(false), adding = signal(false);
  return <View testID="cde-structure-panel" style={{ flex: 1, minHeight: 0, borderRadius: 10, overflow: 'hidden',
    backgroundColor: theme.color('bg-surface'), boxShadow: theme.token('shadow-lg') }}>
    <View style={{ height: 29, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 2,
      borderBottomWidth: 1, borderColor: theme.color('border-default') }}>
      <OcText style={{ flex: 1 }}>{t('cardDesigner.panels.structureTree')}</OcText>
      <OcButton size="sm" iconOnly icon="mdiMagnify" active={search()} accessibilityLabel={t('cardDesigner.panels.structureTree')}
        onPress={() => { search.set(!search()); filter.set(''); }} />
      <OcButton size="sm" iconOnly icon="mdiPlus" testID="cde-add-block"
        accessibilityLabel={t('cardDesigner.blockActions.addRoot')} disabled={props.frozen}
        onPress={() => adding.set(!adding())} />
      <OcButton size="sm" iconOnly icon="mdiContentCopy" testID="cde-copy-block"
        accessibilityLabel={t('cardDesigner.blockActions.duplicateSelected')} disabled={props.frozen || !selected().length}
        onPress={() => props.send({ type: 'layer', ids: selected(), action: 'duplicate' })} />
      <OcButton size="sm" iconOnly icon="mdiTrashCanOutline" testID="cde-delete-block"
        accessibilityLabel={t('cardDesigner.blockActions.deleteSelected')} disabled={props.frozen || !selected().length}
        onPress={() => props.send({ type: 'layer', ids: selected(), action: 'delete' })} />
    </View>
    {search() && <OcFieldInput size="sm" fullWidth value={filter()} onChange={filter.set} />}
    {adding() && <OcSelect size="sm" fullWidth disabled={props.frozen}
        placeholder={t('cardDesigner.blockActions.addRoot')} options={addOptions()} onCommit={value => {
          const blockType = CARD_BLOCK_TYPES.find(type => type === value);
          if (blockType) props.send({ type: 'addBlock', blockType });
          adding.set(false);
        }} />}
    <View focusable style={{ flex: 1, minHeight: 0, padding: 8 }} onKeyDown={event => props.shortcut?.(event)}>
      <OcTree testID="cde-layers" data={layers()} virtualized style={{ flex: 1, minHeight: 0 }}
        scrollToSelection={props.scrollToSelection ?? true} selectionMode="multiple"
        selectedKeys={props.state.selected} expandedKeys={expanded()} filter={filter()}
        registerApi={api => { tree = api; props.registerTree(api); }}
        onExpansionChange={event => expanded.set(event.expanded
          ? [...expanded(), event.key] : expanded().filter(id => id !== event.key))}
        onSelectionChange={event => props.send({ type: 'selectBlocks', ids: event.selectedKeys })}
        onRenameCommit={event => props.send({ type: 'rename', target: 'block', id: event.key, name: event.name })}
        onAction={event => blockAction(event.key, event.actionKey)} actionVisibility="always"
        dropRule={rule()} onMove={move => props.send({ type: 'moveBlocks', move })} />
    </View>
  </View>;
}
