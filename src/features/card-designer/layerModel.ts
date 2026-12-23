import { t } from '../../foundation/i18n';
import type { OcNode, OcNodeAction, OcNodeCollection, OcNodeDropRule, OcNodeVisual } from '../../components/standard/ocNode';
import { CARD_BLOCK_TYPES } from '../card-properties/types';
import type { InstanceSummary, LayerSummary } from './designerPorts';
import { BLUEPRINT_CARD_ID } from './gridModel';

export const isContainer = (layer: LayerSummary) =>
  layer.type === 'simple-container-block' || layer.type === 'flow-container-block';

export function availableParents(instances: readonly InstanceSummary[], active: InstanceSummary) {
  const denied = new Set([active.id]);
  const children = new Map<string, string[]>();
  for (const instance of instances) {
    for (const parent of instance.extends ?? []) {
      const ids = children.get(parent) ?? [];
      ids.push(instance.id);
      children.set(parent, ids);
    }
  }
  for (const id of denied) for (const child of children.get(id) ?? []) denied.add(child);
  for (const id of active.extends ?? []) denied.add(id);
  return instances.filter(item => !denied.has(item.id)).map(item => ({ value: item.id, label: item.name }));
}

export function instanceTree(instances: readonly InstanceSummary[], frozen: boolean): OcNodeCollection {
  const items = new Map<string, OcNode>();
  items.set(BLUEPRINT_CARD_ID, { label: t('cardDesigner.dataTable.blueprint'), tone: 'accent',
    visual: { type: 'icon', icon: 'mdiCardsOutline', iconTone: 'accent' } });
  for (const item of instances) {
    items.set(item.id, {
      label: item.name || item.id, tone: item.excludeFromExport ? 'muted' : undefined,
      visual: { type: 'icon', icon: 'mdiCardTextOutline', iconTone: item.excludeFromExport ? 'muted' : 'file-opencard' },
      renamable: !frozen, searchText: item.name + ' ' + item.id, tail: '×' + item.amount,
      contextActions: frozen ? [] : ['rename', 'duplicate', 'delete'].map(key => ({
        key, title: t('cardDesigner.treeActions.' + key),
      })),
    });
  }
  return { rootKeys: [...items.keys()], items, children: new Map() };
}

const button = (key: string, title: string, icon: string): OcNodeAction => ({ key, title, icon, alwaysVisible: true });
const tree = (key: string) => t('cardDesigner.treeActions.' + key);
export const layerVisuals: Record<LayerSummary['type'], Extract<OcNodeVisual, { type: 'icon' }>> = {
  'text-block': { type: 'icon', icon: 'mdiTextBoxOutline', iconTone: 'block-text' },
  'shape-block': { type: 'icon', icon: 'mdiShapeOutline', iconTone: 'block-shape' },
  'image-block': { type: 'icon', icon: 'mdiImageOutline', iconTone: 'block-image' },
  'qrcode-block': { type: 'icon', icon: 'mdiQrcode', iconTone: 'block-qrcode' },
  'simple-container-block': { type: 'icon', icon: 'mdiViewGridOutline', iconTone: 'block-simple-container' },
  'flow-container-block': { type: 'icon', icon: 'mdiViewSequentialOutline', iconTone: 'block-flow-container' },
  'slot-block': { type: 'icon', icon: 'mdiSelection', iconTone: 'block-flow-container' },
  'custom-block': { type: 'icon', icon: 'mdiToyBrickOutline', iconTone: 'block-simple-container' },
};
export function layerTree(layers: readonly LayerSummary[], frozen: boolean): OcNodeCollection {
  const rootKeys: string[] = [];
  const items = new Map<string, OcNode>();
  const children = new Map<string, string[]>();
  for (const layer of layers) {
    if (layer.parentId) {
      const group = children.get(layer.parentId) ?? [];
      group.push(layer.id);
      children.set(layer.parentId, group);
    } else rootKeys.push(layer.id);
    const toggles: OcNodeAction[] = [];
    const menu: OcNodeAction[] = [];
    if (!frozen) {
      if (!layer.locked) {
        toggles.push(button('visibility', tree(layer.hidden ? 'show' : 'hide'), layer.hidden ? 'mdiEyeOffOutline' : 'mdiEyeOutline'));
        if (isContainer(layer)) {
          toggles.push(button('package', tree(layer.packaged ? 'unpackage' : 'package'), 'mdiPackageVariantClosed'));
          if (!layer.packaged) menu.push({
            key: 'add', title: tree('addChild'),
            children: CARD_BLOCK_TYPES.map(type => ({ key: type, title: t('cardDesigner.blockNames.' + type) })),
          });
        }
        for (const [key, name] of [
          ['copy', 'copyBlock'], ['paste', 'pasteBlock'], ['rename', 'rename'], ['duplicate', 'duplicate'],
          ['bring-forward', 'bringForward'], ['send-backward', 'sendBackward'], ['delete', 'delete'],
        ]) menu.push({ key, title: tree(name) });
      }
      toggles.push(button('lock', t(layer.locked ? 'editorUi.unlock' : 'editorUi.lock'),
        layer.locked ? 'mdiLockOutline' : 'mdiLockOpenOutline'));
      menu.push({ key: 'customBlock', title: tree('exportCustomBlock') });
    }
    items.set(layer.id, {
      label: layer.label || t('cardDesigner.blockNames.' + layer.type),
      visual: layerVisuals[layer.type],
      draggable: !frozen && !layer.locked, renamable: !frozen && !layer.locked,
      tone: layer.change === 'added' ? 'success' : layer.change === 'removed' ? 'danger'
        : layer.change === 'changed' ? 'warning' : layer.hidden ? 'muted' : undefined,
      tail: toggles, contextActions: [...toggles, ...menu],
    });
  }
  return { rootKeys, items, children };
}

export function layerDropRule(layers: readonly LayerSummary[]): OcNodeDropRule {
  const byId = new Map(layers.map(layer => [layer.id, layer]));
  return move => {
    if (!move.keys.length || move.keys.some(key => !byId.has(key) || byId.get(key)?.locked)) return null;
    if (!move.targetKey) return { label: t('cardDesigner.dropHints.toFace') };
    const target = byId.get(move.targetKey);
    if (!target) return null;
    const visited = new Set(move.keys);
    let current: LayerSummary | undefined = target;
    while (current) {
      if (visited.has(current.id) || current.locked) return { denied: t('cardDesigner.dropDenied.self') };
      visited.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    if (move.position === 'inside' && (target.packaged || !isContainer(target))) {
      return { denied: t('cardDesigner.dropDenied.' + (target.packaged ? 'packaged' : 'notContainer'), { name: target.label }) };
    }
    return { label: t('cardDesigner.dropHints.' + move.position, { name: target.label }) };
  };
}
