import { t } from '../../foundation/i18n';
import type {
  OcNode, OcNodeAction, OcNodeCollection, OcNodeDropPlan, OcNodeDropRefusal, OcNodeMoveEvent, OcNodeSelectionEvent,
} from '../../components/standard/ocNode';
import type { DesignerIntent, InstanceSummary } from './designerPorts';
import { BLUEPRINT_CARD_ID as master } from './gridModel';
import { availableParents } from './layerModel';

type Card = InstanceSummary;
type Link = { instance: Card; parent: Card };
interface CardTree extends OcNodeCollection {
  links: ReadonlyMap<string, Link>;
  instances: readonly Card[];
}

const action = (key: string, icon: string, label: string): OcNodeAction => ({ key, icon, title: t('cardDesigner.' + label) });
const name = (card: Card) => card.name.trim() || card.id;
const inheritPrefix = 'inherit-from:';

export function instanceTree(instances: readonly Card[], frozen: boolean): CardTree {
  const byId = new Map(instances.map(card => [card.id, card]));
  const items = new Map<string, OcNode>();
  const links = new Map<string, Link>();
  const children = new Map<string, string[]>([[master, instances.map(card => card.id)]]);
  const combine = action('combine', 'mdiMatrix', 'combination.open');
  const rename = action('rename', 'mdiPencilOutline', 'treeActions.rename');
  const duplicate = action('duplicate', 'mdiNumeric2BoxMultipleOutline', 'dataTable.duplicateInstance');
  const remove = action('delete', 'mdiTrashCanOutline', 'dataTable.deleteInstance');
  const create = action('create-inheriting', 'mdiPlus', 'inheritance.createFrom');
  const detach = action('stop-inheriting', 'mdiClose', 'inheritance.remove');
  const include = action('toggle-export', 'mdiPrinterOffOutline', 'inheritance.includeInExport');
  const exclude = action('toggle-export', 'mdiPrinter', 'inheritance.excludeFromExport');
  items.set(master, { label: t('cardDesigner.dataTable.blueprint'),
    visual: { type: 'icon', icon: 'mdiViewDashboard' }, contextActions: frozen ? [] : [combine] });
  for (const card of instances) {
    const toggle = card.excludeFromExport ? include : exclude;
    items.set(card.id, {
      label: name(card), renameValue: card.rawName ?? name(card),
      tone: card.missingName ? 'warning' : card.excludeFromExport ? 'muted' : undefined,
      visual: { type: 'icon', icon: 'mdiViewDashboardEditOutline', iconTone: card.excludeFromExport ? 'muted' : undefined },
      renamable: !frozen, draggable: !frozen, tail: frozen ? undefined : [toggle, rename, duplicate, remove],
      contextActions: frozen ? [] : () => [
        toggle, { type: 'divider', key: 'instance-edit-divider' }, rename, duplicate, create, combine,
        { ...action('inherit', 'mdiArrowUp', 'inheritance.add'),
          children: () => availableParents(instances, card).map(p => ({
            key: inheritPrefix + p.value, title: p.label, icon: 'mdiViewDashboardEditOutline',
          })) },
        { type: 'divider', key: 'instance-delete-divider' }, remove,
      ],
    });
    const rows: string[] = [];
    for (const id of card.extends ?? []) {
      const parent = byId.get(id);
      if (!parent) continue;
      const key = card.id + '\u0000' + id;
      links.set(key, { instance: card, parent });
      rows.push(key);
      items.set(key, { label: name(parent), visual: { type: 'icon', icon: 'mdiArrowUp' },
        tone: parent.missingName ? 'warning' : undefined, draggable: !frozen, tail: frozen ? undefined : [detach] });
    }
    if (rows.length) children.set(card.id, rows);
  }
  return { rootKeys: [master], items, children, links, instances };
}

export function instanceSelection(tree: CardTree, event: OcNodeSelectionEvent): string[] {
  const link = tree.links.get(event.triggerKey);
  if (link) return [link.parent.id];
  const ids = event.selectedKeys.filter(id => id !== master && tree.items.has(id) && !tree.links.has(id));
  return ids.length || !event.selectedKeys.includes(master) ? ids : [master];
}

export function afterDeletion(order: readonly string[], selected: readonly string[], ids: readonly string[]) {
  const removed = new Set(ids);
  const kept = selected.filter(id => !removed.has(id));
  if (kept.length) return kept;
  const last = order.reduce((index, id, i) => removed.has(id) ? i : index, -1);
  return [order[last + 1] ?? order.filter(id => !removed.has(id)).at(-1) ?? master];
}

export function inheritFromMenu(tree: CardTree, ids: readonly string[], actionKey: string) {
  if (!actionKey.startsWith(inheritPrefix)) return [];
  const parent = actionKey.slice(inheritPrefix.length);
  return tree.instances.filter(card => ids.includes(card.id) && availableParents(tree.instances, card).some(p => p.value === parent))
    .map(card => ({ id: card.id, parents: [...card.extends ?? [], parent] }));
}

type Drop = (OcNodeDropPlan & { intent: DesignerIntent }) | OcNodeDropRefusal | null;

export function instanceDrop(tree: CardTree, { keys, targetKey, position }: OcNodeMoveEvent): Drop {
  const hint = (key: string, args?: Record<string, string | number>) => t('cardDesigner.dropHints.' + key, args);
  const deny = (key: string, args?: Record<string, string>) => ({ denied: t('cardDesigner.dropDenied.' + key, args) });
  const link = tree.links.get(keys[0]);
  const target = tree.links.get(targetKey ?? '');
  if (link) {
    if (target?.instance !== link.instance) return deny('inheritanceOnly');
    const order = link.instance.extends ?? [];
    const down = order.indexOf(link.parent.id) < order.indexOf(target.parent.id);
    const side = position === 'inside' ? down ? 'after' : 'before' : position;
    const parents = order.filter(id => id !== link.parent.id);
    parents.splice(parents.indexOf(target.parent.id) + Number(side === 'after'), 0, link.parent.id);
    if (link.parent === target.parent || parents.every((id, i) => id === order[i])) return deny('here');
    return { label: hint(side, { name: name(target.parent) }), landing: { targetKey, position: side },
      intent: { type: 'extends', id: link.instance.id, parents } };
  }
  const cards = tree.instances.filter(card => keys.includes(card.id));
  if (!cards.length) return null;
  const heir = target?.instance ?? (position === 'inside' ? tree.instances.find(card => card.id === targetKey) : undefined);
  if (heir) {
    if (cards.includes(heir)) return deny('inheritSelf');
    const available = new Set(availableParents(tree.instances, heir).map(p => p.value));
    const added = cards.filter(card => available.has(card.id));
    const args = { heir: name(heir), name: name(added[0] ?? cards[0]) };
    if (!added.length) return deny(heir.extends?.includes(cards[0].id) ? 'inherited' : 'cycle', args);
    const parents = [...heir.extends ?? []];
    const index = target ? parents.indexOf(target.parent.id) + Number(position !== 'before') : parents.length;
    parents.splice(index, 0, ...added.map(card => card.id));
    return { label: added.length === 1 ? hint('inherit', args) : hint('inheritMany', { ...args, count: added.length }),
      landing: target && position === 'inside' ? { targetKey, position: 'after' } : undefined,
      intent: { type: 'inherit', changes: [{ id: heir.id, parents }] } };
  }
  const rest = tree.instances.filter(card => !keys.includes(card.id));
  const onMaster = targetKey === master;
  const index = rest.findIndex(card => card.id === targetKey);
  if (onMaster && position === 'before') return deny('blueprint');
  if (!onMaster && targetKey !== null && index < 0) return deny('here');
  const at = onMaster ? 0 : targetKey === null ? rest.length : index + Number(position === 'after');
  const next = [...rest.slice(0, at), ...cards, ...rest.slice(at)];
  if (next.every((card, i) => tree.instances[i] === card)) return deny('here');
  return { label: onMaster ? hint('toStart') : index < 0 ? hint('toEnd') : hint(position, { name: name(rest[index]) }),
    intent: { type: 'moveInstances', ids: cards.map(card => card.id), before: rest[at]?.id ?? null } };
}
