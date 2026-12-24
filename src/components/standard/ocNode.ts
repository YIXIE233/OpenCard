import type { ViewProps } from 'nsh';
import { budgetKeep, foldActionBar } from './actionTypes';
import type { OcActionDivider, OcNodeAction, OcNodeBadge, OcNodeTailPart } from './actionTypes';

export type { OcActionDivider, OcNodeAction, OcNodeBadge, OcNodeTailPart };
export { isNodeTailAction, normalizeNodeTail } from './actionTypes';

export type OcNodeKey = string;
export type OcNodeTone = 'default' | 'muted' | 'subtle' | 'accent' | 'success' | 'warning' | 'danger';
export type OcNodeDropPosition = 'before' | 'inside' | 'after';
export type OcNodeSelectionMode = 'none' | 'single' | 'multiple';
export type OcNodeActivationMode = 'none' | 'single-click' | 'double-click';
export type OcNodeActionVisibility = 'on-interaction' | 'always';

// Node visual: same three variants as the base OcVisual, plus `fit` on images
// (base OcVisual has no fit; OcCover applies it). Style visuals take an NSH style.
export type OcNodeVisual =
  | { type: 'icon'; icon: string; iconTone?: OcNodeAction['iconTone']; label?: string }
  | { type: 'style'; style: ViewProps['style']; label?: string }
  | { type: 'image'; src: string; fit?: 'cover' | 'contain'; label?: string };

export interface OcNodeRenameSelection { start: number; end: number }
export type OcNodeContextEntry = OcNodeAction | OcActionDivider;

export interface OcNode {
  label: string;
  searchText?: string;
  loading?: boolean;
  labelFont?: string;
  visual?: OcNodeVisual;
  badge?: { text: string; tone: 'accent' | 'success' | 'warning' | 'danger' };
  cover?: OcNodeVisual | { type: 'frame'; frame: number; label?: string };
  tone?: OcNodeTone;
  tail?: OcNodeTailPart | readonly OcNodeTailPart[];
  disabled?: boolean;
  disabledReason?: string;
  renamable?: boolean;
  renameValue?: string;
  renameSelection?: OcNodeRenameSelection;
  draggable?: boolean;
  expandable?: boolean;
  childCount?: number;
  contextActions?: readonly OcNodeContextEntry[] | (() => readonly OcNodeContextEntry[]);
}

export interface OcNodeCollection {
  rootKeys: readonly OcNodeKey[];
  items: ReadonlyMap<OcNodeKey, OcNode>;
  children: ReadonlyMap<OcNodeKey, readonly OcNodeKey[]>;
}

export interface OcNodeSelectionEvent { triggerKey: OcNodeKey; selectedKeys: OcNodeKey[] }
export interface OcNodeExpansionEvent { key: OcNodeKey; expanded: boolean }
export interface OcNodeExpansionSyncEvent { expandedKeys: OcNodeKey[] }
export interface OcNodeActivateEvent { key: OcNodeKey }
export interface OcNodeActionEvent { key: OcNodeKey; actionKey: string; source: 'inline' | 'context' }
export interface OcNodeRenameCommitEvent { key: OcNodeKey; name: string }
export interface OcNodeLanding { targetKey: OcNodeKey | null; position: OcNodeDropPosition }
export interface OcNodeMoveEvent extends OcNodeLanding { keys: readonly OcNodeKey[] }
export interface OcNodeDropPlan { label: string; landing?: OcNodeLanding }
export interface OcNodeDropRefusal { denied: string }
export type OcNodeDropRule = (move: OcNodeMoveEvent) => OcNodeDropPlan | OcNodeDropRefusal | null;
export interface OcNodeExternalDropEvent extends OcNodeLanding { payload: readonly string[] }

// Selection resolution (port of shared/ui/node/nodeSelection.ts).
export interface OcNodeSelectionIntent {
  mode: OcNodeSelectionMode;
  orderedEntries: readonly { key: OcNodeKey }[];
  indexByKey?: ReadonlyMap<OcNodeKey, number>;
  selectedKeys: readonly OcNodeKey[];
  triggerKey: OcNodeKey;
  anchorKey: OcNodeKey | null;
  toggle: boolean;
  range: boolean;
}
export interface OcNodeSelectionResolution { selectedKeys: OcNodeKey[]; movesAnchor: boolean }

export function resolveNodeSelection(intent: OcNodeSelectionIntent): OcNodeSelectionResolution | null {
  const { mode, orderedEntries, selectedKeys, triggerKey, anchorKey, toggle, range } = intent;
  if (mode === 'none') return null;
  if (mode === 'multiple' && range) {
    const indexes = intent.indexByKey ?? new Map(orderedEntries.map((e, i) => [e.key, i]));
    const indexOf = (key: OcNodeKey) => indexes.get(key) ?? -1;
    const resolved = anchorKey && indexOf(anchorKey) >= 0 ? anchorKey : selectedKeys[0] ?? triggerKey;
    const a = indexOf(resolved); const b = indexOf(triggerKey);
    const rangeKeys = a < 0 || b < 0 ? [triggerKey]
      : orderedEntries.slice(Math.min(a, b), Math.max(a, b) + 1).map(e => e.key);
    if (!toggle) return { selectedKeys: rangeKeys, movesAnchor: false };
    const merged = new Set([...selectedKeys, ...rangeKeys]);
    return {
      selectedKeys: [...merged].filter(k => indexOf(k) >= 0).sort((x, y) => indexOf(x) - indexOf(y)),
      movesAnchor: false,
    };
  }
  if (mode === 'multiple' && toggle) {
    const next = [...selectedKeys];
    const at = next.indexOf(triggerKey);
    if (at >= 0) next.splice(at, 1); else next.push(triggerKey);
    return { selectedKeys: next, movesAnchor: true };
  }
  return { selectedKeys: [triggerKey], movesAnchor: true };
}

// Expansion (port of nodeExpansion.ts).
export function nodeAncestors(key: OcNodeKey, parents: ReadonlyMap<OcNodeKey, OcNodeKey>): OcNodeKey[] {
  const out: OcNodeKey[] = []; const seen = new Set<OcNodeKey>([key]);
  for (let p = parents.get(key); p && !seen.has(p); p = parents.get(p)) { out.push(p); seen.add(p); }
  return out;
}

export function resolveSelectionExpansion(options: {
  mode: 'expand' | 'expand-exclusive';
  selectedKeys: readonly OcNodeKey[];
  expandedKeys: readonly OcNodeKey[];
  parents: ReadonlyMap<OcNodeKey, OcNodeKey>;
}): OcNodeKey[] | null {
  const { mode, selectedKeys, expandedKeys, parents } = options;
  const ancestors = selectedKeys.flatMap(k => nodeAncestors(k, parents));
  const selected = new Set(selectedKeys);
  const next = mode === 'expand-exclusive'
    ? [...new Set([...ancestors, ...expandedKeys.filter(k =>
      [k, ...nodeAncestors(k, parents)].some(item => selected.has(item)))])]
    : [...new Set([...expandedKeys, ...ancestors])];
  return next.length === expandedKeys.length && next.every((k, i) => k === expandedKeys[i]) ? null : next;
}

// Filter (port of nodeFilter.ts, minus the Vue composable shell).
export function createFilterMatcher(query: string): ((text: string) => boolean) | null {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return null;
  const pattern = /[*?]/.test(needle)
    ? new RegExp(`^${needle.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.')}$`, 'su')
    : null;
  return text => {
    const value = text.toLocaleLowerCase();
    return value.includes(needle) || Boolean(pattern?.test(value));
  };
}

export function filterNodeCollection(data: OcNodeCollection, query: string): {
  data: OcNodeCollection; openKeys: ReadonlySet<OcNodeKey>;
} {
  const matches = createFilterMatcher(query);
  const openKeys = new Set<OcNodeKey>();
  if (!matches) return { data, openKeys };
  const children = new Map(data.children);
  const kept = new Map<OcNodeKey, boolean>();
  const matchesNode = (key: OcNodeKey): boolean => {
    const item = data.items.get(key);
    return Boolean(item && (matches(item.label) || (item.searchText && matches(item.searchText))));
  };
  const keep = (key: OcNodeKey): boolean => {
    const known = kept.get(key);
    if (known !== undefined) return known;
    kept.set(key, false);
    const matching = (data.children.get(key) ?? []).filter(keep);
    if (matching.length > 0) { children.set(key, matching); openKeys.add(key); }
    const result = matching.length > 0 || matchesNode(key);
    kept.set(key, result);
    return result;
  };
  return { data: { rootKeys: data.rootKeys.filter(keep), items: data.items, children }, openKeys };
}

// Visible-entry structure (port of OcTree's watcher build, synchronous).
export interface OcTreeEntry {
  key: OcNodeKey; item: OcNode; level: number;
  parentKey: OcNodeKey | null; guideRows: number; index: number;
}
export interface OcTreeStructure {
  entries: OcTreeEntry[];
  parentMap: Map<OcNodeKey, OcNodeKey>;
  indexByKey: Map<OcNodeKey, number>;
  childCounts: Map<OcNodeKey, number>;
  focusableKeys: OcNodeKey[];
  focusablePositions: Map<OcNodeKey, number>;
}

export function buildVisibleEntries(
  data: OcNodeCollection, expandedKeys: readonly OcNodeKey[],
): OcTreeStructure {
  const expanded = new Set(expandedKeys);
  const entries: OcTreeEntry[] = [];
  const indexByKey = new Map<OcNodeKey, number>();
  const parentMap = new Map<OcNodeKey, OcNodeKey>();
  const childCounts = new Map<OcNodeKey, number>();
  const focusableKeys: OcNodeKey[] = [];
  const focusablePositions = new Map<OcNodeKey, number>();
  for (const [key, children] of data.children) {
    let count = 0;
    for (const child of children) {
      parentMap.set(child, key);
      if (data.items.has(child) && !data.items.get(child)?.disabled) count += 1;
    }
    childCounts.set(key, count);
  }
  const visiting = new Set<OcNodeKey>(); const visited = new Set<OcNodeKey>();
  const visit = (key: OcNodeKey, level: number, parentKey: OcNodeKey | null): void => {
    if (visiting.has(key) || visited.has(key)) return;
    const item = data.items.get(key);
    if (!item) return;
    visited.add(key); visiting.add(key);
    const entry: OcTreeEntry = { key, item, level, parentKey, guideRows: 0, index: entries.length };
    entries.push(entry); indexByKey.set(key, entry.index);
    if (!item.disabled) { focusablePositions.set(key, focusableKeys.length); focusableKeys.push(key); }
    if (expanded.has(key)) {
      let lastChildIndex = entry.index;
      for (const child of data.children.get(key) ?? []) {
        lastChildIndex = entries.length;
        visit(child, level + 1, key);
      }
      entry.guideRows = Math.max(0, lastChildIndex - entry.index);
    }
    visiting.delete(key);
  };
  for (const key of data.rootKeys) visit(key, 0, null);
  return { entries, parentMap, indexByKey, childCounts, focusableKeys, focusablePositions };
}

export function isNodeExpandable(data: OcNodeCollection, key: OcNodeKey): boolean {
  return data.items.get(key)?.expandable ?? ((data.children.get(key)?.length ?? 0) > 0);
}
export function nodeChildCount(
  structure: OcTreeStructure, data: OcNodeCollection, key: OcNodeKey,
): number {
  return structure.childCounts.get(key) ?? data.items.get(key)?.childCount ?? 0;
}
export function formatChildCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

// Context-menu entries: trim/collapse dividers (port of resolveContextActions).
export function resolveContextActions(item: OcNode | undefined): OcNodeContextEntry[] {
  const result: OcNodeContextEntry[] = [];
  const entries = item?.contextActions;
  for (const entry of (typeof entries === 'function' ? entries() : entries) ?? []) {
    if (entry.type === 'divider') {
      if (result.length > 0 && result[result.length - 1]?.type !== 'divider') result.push(entry);
      continue;
    }
    result.push(entry);
  }
  if (result[result.length - 1]?.type === 'divider') result.pop();
  return result;
}

// Drag geometry (port of nodeDragGeometry.ts).
export interface OcDragPoint { x: number; y: number }
const MAX_BOW = 40; const HEAD_LENGTH = 7; const MAX_SCROLL_SPEED = 0.8;
export function nodeDragCurve(from: OcDragPoint, to: OcDragPoint, start = 0, end = 1): {
  line: string; tip: OcDragPoint; angle: number; middle: OcDragPoint;
} {
  const bow = Math.min(MAX_BOW, Math.abs(to.y - from.y) / 4);
  const control = { x: (from.x + to.x) / 2 + bow * 2, y: (from.y + to.y) / 2 };
  const blend = (a: number, b: number, axis: 'x' | 'y') =>
    (1 - a) * (1 - b) * from[axis] + ((1 - a) * b + a * (1 - b)) * control[axis] + a * b * to[axis];
  const at = (a: number, b: number): OcDragPoint => ({ x: blend(a, b, 'x'), y: blend(a, b, 'y') });
  const slope = (axis: 'x' | 'y') => (1 - end) * (control[axis] - from[axis]) + end * (to[axis] - control[axis]);
  const angle = Math.atan2(slope('y'), slope('x'));
  const tip = at(end, end);
  const base = { x: tip.x - Math.cos(angle) * HEAD_LENGTH, y: tip.y - Math.sin(angle) * HEAD_LENGTH };
  return {
    line: `M${at(start, start).x} ${at(start, start).y}Q${at(start, end).x} ${at(start, end).y} ${base.x} ${base.y}`,
    tip, angle: angle * 180 / Math.PI, middle: at(0.5, 0.5),
  };
}
export function edgeScrollSpeed(y: number, top: number, bottom: number, zone: number): number {
  if (zone <= 0 || bottom - top < zone * 2) return 0;
  const overshoot = y < top + zone ? y - (top + zone) : Math.max(0, y - (bottom - zone));
  return Math.max(-1, Math.min(1, overshoot / zone)) * MAX_SCROLL_SPEED;
}
export function landingFromRatio(ratio: number): OcNodeDropPosition {
  return ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside';
}

// Tree tail overflow (port of useTreeTailActions resolveTailParts, pure form).
export function resolveTreeTailParts(
  parts: readonly OcNodeTailPart[],
  options: {
    key: OcNodeKey; level: number; treeSlots: number;
    indentStep: number; tailSlot: number; overflowTitle: string;
  },
): readonly OcNodeTailPart[] {
  const pinned = parts.filter(p => typeof p !== 'string' && p.type !== 'badge' && p.alwaysVisible).length;
  const budget = options.treeSlots - Math.ceil(options.level * options.indentStep / options.tailSlot) - pinned;
  const { visible, overflow } = foldActionBar(parts, budgetKeep(parts, Math.max(1, budget)));
  if (overflow.length === 0) return parts;
  return [...visible, {
    key: `__oc-tree-action-overflow__:${options.key}`,
    icon: 'mdiDotsHorizontal',
    title: options.overflowTitle,
    children: overflow,
  }];
}
