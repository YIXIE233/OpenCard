import { actionChildren } from './actionTypes';
import type { MenuItem } from 'nsh/desktop';
import type { OcNodeContextEntry, OcNodeKey, OcTreeStructure } from './ocNode';

export interface OcTreeKeyModifiers { control: boolean; platform: boolean; shift: boolean }
export interface OcTreeKeyDeps {
  focusable: () => OcTreeStructure;
  isDisabled: (key: OcNodeKey) => boolean;
  isExpandable: (key: OcNodeKey) => boolean;
  isExpanded: (key: OcNodeKey) => boolean;
  onToggle: (key: OcNodeKey) => void;
  onFocusEntry: (key: OcNodeKey) => void;
  onBeginRename: (key: OcNodeKey) => void;
  onOpenMenu: (key: OcNodeKey) => void;
  onSelectActivate: (key: OcNodeKey, e: { modifiers: OcTreeKeyModifiers }) => void;
}

// Row keyboard contract (port of OcTree.vue handleRowKeydown): ArrowUp/Down wrap
// through focusable rows, Home/End jump, Right expands a closed expandable row,
// Left collapses an open one, F2 renames, ContextMenu/Shift+F10 opens the menu,
// Enter/Space selects and (mode dependent) activates.
export function createTreeKeyHandler(deps: OcTreeKeyDeps) {
  return (e: { key: string; modifiers: OcTreeKeyModifiers }, key: OcNodeKey) => {
    if (deps.isDisabled(key)) return;
    const st = deps.focusable();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const pos = st.focusablePositions.get(key);
      if (pos === undefined || !st.focusableKeys.length) return;
      const n = st.focusableKeys.length;
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      deps.onFocusEntry(st.focusableKeys[(pos + dir + n) % n]!);
    } else if (e.key === 'Home') {
      const first = st.focusableKeys[0]; if (first) deps.onFocusEntry(first);
    } else if (e.key === 'End') {
      const last = st.focusableKeys[st.focusableKeys.length - 1];
      if (last) deps.onFocusEntry(last);
    } else if (e.key === 'ArrowRight' && deps.isExpandable(key) && !deps.isExpanded(key)) {
      deps.onToggle(key);
    } else if (e.key === 'ArrowLeft' && deps.isExpandable(key) && deps.isExpanded(key)) {
      deps.onToggle(key);
    } else if (e.key === 'F2') {
      deps.onBeginRename(key);
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.modifiers.shift)) {
      deps.onOpenMenu(key);
    } else if (e.key === 'Enter' || e.key === ' ') {
      deps.onSelectActivate(key, e);
    }
  };
}

export function treeActionMenuItems(
  entries: readonly OcNodeContextEntry[], nodeKey: OcNodeKey,
  onSelect: (nodeKey: OcNodeKey, actionKey: string) => void,
): MenuItem[] {
  const items: MenuItem[] = [];
  for (const entry of entries) {
    if (entry.type === 'divider') { items.push({ type: 'separator' }); continue; }
    const children = actionChildren(entry);
    items.push({
      label: entry.title ?? entry.key, disabled: entry.disabled, checked: entry.active,
      ...(children.length ? { submenu: treeActionMenuItems(children, nodeKey, onSelect) }
        : { onSelect: () => onSelect(nodeKey, entry.key) }),
    });
  }
  return items;
}
