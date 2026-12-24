import { t } from '../../foundation/i18n';
import type { OcNode, OcNodeAction, OcNodeCollection, OcNodeDropRule, OcNodeVisual } from '../../components/standard/ocNode';
import { CARD_BLOCK_TYPES } from '../card-properties/types';
import type { InstanceSummary, LayerSummary } from './designerPorts';

export function designerName(rawName: string, labels: Readonly<Record<string, string>>) {
  const stack = new Set<string>();
  let missingName = false;
  const resolve = (raw: string): string => raw.replace(/(\\?)\{\{\s*dictionary\s*:\s*([^{}]+?)\s*\}\}/gi, (token, escape, key) => {
    if (escape) return token.slice(1);
    if (!Object.prototype.hasOwnProperty.call(labels, key) || stack.has(key)) {
      missingName = true;
      return key;
    }
    stack.add(key);
    const value = resolve(labels[key]);
    stack.delete(key);
    return value;
  });
  return { rawName, name: resolve(rawName), missingName };
}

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

const button = (key: string, title: string, icon: string): OcNodeAction => ({ key, title, icon });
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
  const parents = new Map(layers.map(layer => [layer.id, layer]));
  const copy = button('copy', tree('copyBlock'), 'mdiContentCopy');
  const paste = button('paste', tree('pasteBlock'), 'mdiContentPaste');
  const rename = button('rename', tree('rename'), 'mdiPencilOutline');
  const duplicate = button('duplicate', tree('duplicate'), 'mdiNumeric2BoxMultipleOutline');
  const remove = button('delete', tree('delete'), 'mdiTrashCanOutline');
  const custom = button('customBlock', tree('exportCustomBlock'), 'mdiToyBrickOutline');
  const add = { ...button('add', tree('addChild'), 'mdiPlus'),
    children: CARD_BLOCK_TYPES.map(key => ({ key, title: t('cardDesigner.blockNames.' + key) })) };
  for (const layer of layers) {
    // The native projection is pre-order. A packed container is one structure row.
    const parent = layer.parentId ? parents.get(layer.parentId) : undefined;
    if (parent && (parent.packaged || !items.has(parent.id))) continue;
    if (layer.parentId) {
      const group = children.get(layer.parentId) ?? [];
      group.push(layer.id);
      children.set(layer.parentId, group);
    } else rootKeys.push(layer.id);
    const visible = button('visibility', tree(layer.hidden ? 'show' : 'hide'), layer.hidden ? 'mdiEyeOffOutline' : 'mdiEyeOutline');
    const pack = button('package', tree(layer.packaged ? 'unpackage' : 'package'), 'mdiPackageVariantClosed');
    const structure = isContainer(layer) ? layer.packaged ? [pack] : [add, pack, custom] : [];
    const commands = layer.packaged ? [rename, pack, duplicate, remove] : [copy, paste, rename, ...structure, duplicate, remove];
    const toggles = layer.locked ? [button('lock', t('editorUi.unlock'), 'mdiLockOutline')] : [visible, ...commands];
    const source = layer.type === 'custom-block' && layer.source ? [layer.source] : [];
    const presentation = layerVisuals[layer.type];
    const visual = presentation && { ...presentation, icon: layer.packaged ? 'mdiPackageVariantClosed' : presentation.icon,
      iconTone: layer.hidden ? 'muted' as const : presentation.iconTone };
    const ordering = () => {
      if (parent?.type === 'flow-container-block') return [];
      const siblings = layer.parentId ? children.get(layer.parentId)! : rootKeys;
      return [
        { type: 'divider' as const, key: 'block-layer-divider' },
        { ...button('bring-forward', tree('bringForward'), 'mdiArrangeBringForward'), disabled: siblings.at(-1) === layer.id },
        { ...button('send-backward', tree('sendBackward'), 'mdiArrangeSendBackward'), disabled: siblings[0] === layer.id },
      ];
    };
    items.set(layer.id, {
      label: layer.label || t('cardDesigner.blockNames.' + layer.type),
      renameValue: layer.rawName,
      visual,
      draggable: !frozen && !layer.locked, renamable: !frozen && !layer.locked,
      tone: layer.change === 'added' ? 'success' : layer.change === 'removed' ? 'danger'
        : layer.change === 'changed' || layer.missingName ? 'warning' : undefined,
      tail: frozen ? undefined : [...source, ...toggles],
      contextActions: frozen ? [] : layer.locked ? toggles : () => [
        visible, { type: 'divider', key: 'block-edit-divider' }, copy, paste, rename, duplicate, ...ordering(),
        { type: 'divider', key: 'block-structure-divider' }, ...structure, { type: 'divider', key: 'block-delete-divider' }, remove,
      ],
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
