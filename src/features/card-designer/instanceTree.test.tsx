import { expect, open, test } from 'nsh/test';
import { resolveContextActions } from '../../components/standard/ocNode';
import { treeActionMenuItems } from '../../components/standard/ocTreeKeys';
import { BLUEPRINT_CARD_ID as master } from './gridModel';
import { afterDeletion, inheritFromMenu, instanceDrop, instanceSelection, instanceTree } from './instanceTree';
import { designerName, layerTree } from './layerModel';

const cards = [
  { id: 'red', amount: 1, ...designerName('{{dictionary:color}}', { color: '{{dictionary:r}}', r: 'Red' }) },
  { id: 'four', amount: 1, ...designerName('{{dictionary:four}}', {}) },
  { id: 'both', amount: 2, name: 'Together', extends: ['red', 'four'], excludeFromExport: true },
  { id: 'last', amount: 3, name: 'Tail' },
];
const first = 'both\u0000red';
const second = 'both\u0000four';

test('card tree has one root, ordered links, raw rename names and localized missing-key warnings', () => {
  const tree = instanceTree(cards, false);
  expect(tree.rootKeys).toEqual([master]);
  expect(tree.children.get(master)).toEqual(['red', 'four', 'both', 'last']);
  expect(tree.children.get('both')).toEqual([first, second]);
  expect(tree.items.get('red')?.label).toBe('Red');
  expect(tree.items.get('red')?.renameValue).toBe('{{dictionary:color}}');
  expect(tree.items.get('four')?.tone).toBe('warning');
  expect(tree.items.get('both')?.tone).toBe('muted');
  expect(tree.items.get(first)?.label).toBe('Red');
  expect(tree.items.get(second)?.tone).toBe('warning');
  expect(designerName('\\{{dictionary:key}} {{dictionary:x}}', { x: '{{dictionary:x}}' }).name).toBe('{{dictionary:key}} x');
  const readonly = instanceTree(cards, true);
  expect(readonly.items.get('red')?.draggable).toBe(false);
  expect(readonly.items.get('red')?.tail).toBe(undefined);
});

test('an inheritance row opens the parent, selection skips master and link keys, deletion looks forward first', () => {
  const tree = instanceTree(cards, false);
  expect(instanceSelection(tree, { triggerKey: first, selectedKeys: ['both', first] })).toEqual(['red']);
  const ids = [master, 'four', 'both', first, second, 'last'];
  expect(instanceSelection(tree, { triggerKey: 'last', selectedKeys: ids })).toEqual(['four', 'both', 'last']);
  expect(instanceSelection(tree, { triggerKey: 'red', selectedKeys: [] })).toEqual([]);
  const order = cards.map(c => c.id);
  expect(afterDeletion(order, ['red', 'four'], ['red', 'four'])).toEqual(['both']);
  expect(afterDeletion(order, ['red'], ['four'])).toEqual(['red']);
  expect(afterDeletion(order, ['last'], ['last'])).toEqual(['both']);
  expect(afterDeletion(order, order, order)).toEqual([master]);
});

test('card drop distinguishes reordering from inheritance, rejects cycles and redirects link positions', () => {
  const tree = instanceTree(cards, false);
  const plan = (keys: string[], targetKey: string | null, position: 'before' | 'inside' | 'after' = 'inside') => {
    const drop = instanceDrop(tree, { keys, targetKey, position });
    return drop && 'intent' in drop ? drop : null;
  };
  expect(plan(['both'], 'red')).toBe(null);
  expect(plan(['red'], 'both')).toBe(null);
  expect(plan(['red'], master, 'before')).toBe(null);
  expect(plan(['red'], master)).toBe(null);
  expect(plan(['both'], master)?.intent).toEqual({ type: 'moveInstances', ids: ['both'], before: 'red' });
  expect(plan(['four', 'red'], null)?.intent).toEqual({ type: 'moveInstances', ids: ['red', 'four'], before: null });
  expect(plan(['last'], first)?.landing).toEqual({ targetKey: first, position: 'after' });
  expect(plan(['last'], first)?.intent).toEqual({ type: 'inherit', changes: [{ id: 'both', parents: ['red', 'last', 'four'] }] });
  expect(plan([first], second)?.intent).toEqual({ type: 'extends', id: 'both', parents: ['four', 'red'] });
  expect(plan([first], 'red')).toBe(null);
  expect(inheritFromMenu(tree, ['red', 'last'], 'inherit-from:both')).toEqual([{ id: 'last', parents: ['both'] }]);
});

test('native tree menu resolves the parent list lazily and routes its leaf to the original card', () => {
  const tree = instanceTree(cards, false);
  const actions = resolveContextActions(tree.items.get('red'));
  const chosen: string[] = [];
  const menu = treeActionMenuItems(actions, 'red', (key, action) => chosen.push(key, action));
  const branch = menu.find(entry => 'submenu' in entry);
  const parents = branch && 'submenu' in branch ? branch.submenu : [];
  // "both" depends on red already; offering it here would form a cycle.
  expect(parents?.map(item => item && 'label' in item && item.label)).toEqual(['four', 'Tail']);
  const leaf = parents?.[1];
  if (leaf && 'onSelect' in leaf) leaf.onSelect?.();
  expect(chosen).toEqual(['red', 'inherit-from:last']);
  expect(inheritFromMenu(tree, [chosen[0]], chosen[1])).toEqual([{ id: 'red', parents: ['last'] }]);
});

test('packaged layers hide descendants, visible commands follow original row order', () => {
  const layers = layerTree([
    { id: 'g', label: 'Group', type: 'simple-container-block', packaged: true },
    { id: 'c', label: 'Child', type: 'text-block', parentId: 'g' },
    { id: 't', label: 'Title', type: 'text-block', hidden: true },
  ], false);
  expect(layers.items.has('c')).toBe(false);
  expect(layers.children.has('g')).toBe(false);
  expect(layers.items.get('t')?.visual).toEqual({ type: 'icon', icon: 'mdiTextBoxOutline', iconTone: 'muted' });
  const tail = layers.items.get('t')?.tail;
  expect(Array.isArray(tail) && tail.map(item => item.key)).toEqual(['visibility', 'copy', 'paste', 'rename', 'duplicate', 'delete']);
});

test('card and structure trees toggle independently without changing the card on an icon click', async () => {
  const app = await open('./DesignerTestApp.tsx', { platform: 'windows', width: 1330, height: 820 });
  const row = (id: string) => 'id:cde-instances >> id:tree-row:' + id;
  const icon = (id: string) => row(id) + ' >> id:tree-icon';
  expect(app.shows(row('b'))).toBe(true);
  await app.press(icon(master));
  expect(app.shows(row('b'))).toBe(false);
  await app.press(icon(master));
  expect(app.accessibility(row('b') + ' >> role:option')?.selected).toBe(true);
  await app.press(icon('b'));
  expect(app.count('id:cde-instances >> Sun')).toBe(2);
  await app.press(row('b\u0000a') + ' >> role:option');
  expect(app.accessibility(row('a') + ' >> role:option')?.selected).toBe(true);
  await app.press('id:cde-layers >> id:tree-row:group >> id:tree-icon');
  expect(app.shows('id:cde-layers >> id:tree-row:title')).toBe(true);
  await app.press('id:cde-layers >> id:tree-row:title >> role:treeitem');
  await app.press('id:cde-layers >> id:tree-row:group >> id:tree-icon');
  expect(app.shows('id:cde-layers >> id:tree-row:title')).toBe(false);
  expect(app.accessibility(row('a') + ' >> role:option')?.selected).toBe(true);
  await app.press('Compare');
  expect(app.shows('cde-add-card')).toBe(false);
  expect(app.shows('cde-delete-block')).toBe(false);
});
