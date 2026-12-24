import { computed, effect, linkedSignal, Scroll, signal, View } from 'nsh';
import type { ScrollRef, ViewProps } from 'nsh';
import { Menu } from 'nsh/desktop';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import type { OcViewProps } from '../base/control';
import { OcText } from '../base/OcText';
import {
  buildVisibleEntries, filterNodeCollection, isNodeExpandable,
  nodeChildCount, resolveContextActions,
  resolveNodeSelection, resolveSelectionExpansion, resolveTreeTailParts,
} from './ocNode';
import type {
  OcNodeActionEvent, OcNodeActionVisibility, OcNodeActivationMode, OcNodeCollection,
  OcNodeDropRule, OcNodeExpansionEvent, OcNodeExpansionSyncEvent, OcNodeExternalDropEvent,
  OcNodeKey, OcNodeLanding, OcNodeMoveEvent, OcNodeRenameCommitEvent, OcNodeSelectionEvent,
  OcNodeSelectionMode, OcTreeEntry, OcTreeStructure,
} from './ocNode';
import { OcTreeRow } from './OcTreeRow';
import { OcTreeDragPreview } from './OcTreeDragPreview';
import { normalizeNodeTail } from './actionTypes';
import { createTreeFocus, createTreeKeyHandler, treeActionMenuItems } from './ocTreeKeys';
import { landingFromDragEvent, resolveLandingFor, useTreeDrag } from './ocTreeDrag';

export interface OcTreeApi { beginRename: (key: OcNodeKey) => void }
export interface OcTreeProps extends OcViewProps {
  data: OcNodeCollection;
  selectedKeys?: readonly OcNodeKey[];
  expandedKeys?: readonly OcNodeKey[];
  selectionMode?: OcNodeSelectionMode;
  activationMode?: OcNodeActivationMode;
  role?: 'tree' | 'listbox' | 'menu';
  fill?: boolean;
  selectionExpansionMode?: 'none' | 'expand' | 'expand-exclusive';
  scrollToSelection?: boolean;
  virtualized?: boolean;
  actionOverflowTitle?: string;
  actionVisibility?: OcNodeActionVisibility;
  tabNavigation?: 'roving' | 'none';
  placeholder?: string;
  filter?: string;
  externalDrop?: boolean;
  dropRule?: OcNodeDropRule;
  emptyText?: string;
  registerApi?: (api: OcTreeApi) => void;
  onSelectionChange?: (e: OcNodeSelectionEvent) => void;
  onExpansionChange?: (e: OcNodeExpansionEvent) => void;
  onExpansionSync?: (e: OcNodeExpansionSyncEvent) => void;
  onNodeActivate?: (e: { key: OcNodeKey }) => void;
  onAction?: (e: OcNodeActionEvent) => void;
  onRenameCommit?: (e: OcNodeRenameCommitEvent) => void;
  onMove?: (e: OcNodeMoveEvent) => void;
  onExternalDrop?: (e: OcNodeExternalDropEvent) => void;
  onExternalDragState?: (active: boolean) => void;
  onClearFilter?: () => void;
}

const EMPTY_DATA: OcNodeCollection = {
  rootKeys: [], items: new Map(), children: new Map(),
};
const VIRTUAL_OVERSCAN_ROWS = 6;

export function OcTree(props: OcTreeProps) {
  const theme = useOcTheme();
  const data = () => props.data ?? EMPTY_DATA;
  const pitch = () => theme.number('size-md') + theme.number('space-2xs');
  const tailSlot = () => theme.number('size-sm') + theme.number('space-2xs');
  const renamingKey = signal<OcNodeKey | null>(null);
  const renameDraft = signal('');
  const closedFilterKeys = linkedSignal<ReadonlySet<OcNodeKey>>(() => { void props.filter; return new Set(); });
  const tailSlots = signal(1);
  const scrollTop = signal(0);
  const viewportH = signal(0);
  const virtual = Boolean(props.virtualized);
  let scrollRef: ScrollRef | null = null;
  const focus = createTreeFocus(() => scrollRef, scrollTop, virtual);
  let plainActive: OcNodeKey | null = null;
  let plainAnchor: OcNodeKey | null = null;
  let plainRenaming: OcNodeKey | null = null;
  const setRenaming = (key: OcNodeKey | null) => { plainRenaming = key; renamingKey.set(key); };
  const selectedKeys = () => props.selectedKeys ?? [];
  const rowRole = (): 'treeitem' | 'menuitem' | 'option' =>
    props.role === 'menu' ? 'menuitem' : props.role === 'listbox' ? 'option' : 'treeitem';
  const filteredView = computed(() => {
    const f = filterNodeCollection(data(), props.filter ?? '');
    const active = (props.filter ?? '').trim() !== '';
    if (!active) {
      return { data: data(), expandedKeys: props.expandedKeys ?? [], active, openKeys: f.openKeys };
    }
    const closed = closedFilterKeys();
    const expanded = [...new Set([...(props.expandedKeys ?? []), ...f.openKeys])]
      .filter(k => !f.openKeys.has(k) || !closed.has(k));
    return { data: f.data, expandedKeys: expanded, active, openKeys: f.openKeys };
  });
  const isExpanded = (key: OcNodeKey) => filteredView().expandedKeys.includes(key);
  const isSelected = (key: OcNodeKey) => selectedKeys().includes(key);
  const isExpandable = (key: OcNodeKey) => isNodeExpandable(data(), key);
  const structure = computed<OcTreeStructure>(() => {
    const f = filteredView();
    return buildVisibleEntries(f.data, f.expandedKeys);
  });
  const activeKey = linkedSignal<OcNodeKey | null>(() => {
    const st = structure();
    return plainActive && st.focusablePositions.has(plainActive) ? plainActive : st.focusableKeys[0] ?? null;
  });
  const setActive = (key: OcNodeKey | null) => { plainActive = key; activeKey.set(key); };
  effect(() => {
    if (plainRenaming && !data().items.has(plainRenaming)) queueMicrotask(() => { setRenaming(null); renameDraft.set(''); });
  });
  effect(() => {
    const mode = props.selectionExpansionMode ?? 'none';
    const sel = selectedKeys();
    if (!sel.length || mode === 'none' || props.filter?.trim()) return;
    // Watch the parent collection, not expandedKeys. A user may collapse a
    // selected child's ancestor until the next selection or topology change.
    void data();
    let stale = false;
    queueMicrotask(() => {
      if (stale) return;
      const next = resolveSelectionExpansion({
        mode, selectedKeys: sel, expandedKeys: props.expandedKeys ?? [],
        parents: structure().parentMap,
      });
      if (next) props.onExpansionSync?.({ expandedKeys: next });
    });
    return () => { stale = true; };
  });
  effect(() => {
    props.registerApi?.({ beginRename });
  });
  const ensureVisible = (key: OcNodeKey) => {
    if (!props.virtualized) return;
    const index = structure().indexByKey.get(key);
    if (index === undefined) return;
    const rowTop = index * pitch();
    const top = scrollTop(); const vh = viewportH();
    let y = top;
    if (rowTop < top) y = rowTop;
    else if (vh > 0 && rowTop + pitch() > top + vh) y = rowTop + pitch() - vh;
    if (y !== top) { scrollTop.set(y); scrollRef?.scrollTo({ y, animated: false }); }
  };
  // NSH focusable=false also disallows ref.focus(). With tabNavigation=none
  // expose only the explicitly focused row, and remove the stop on blur.
  const directFocus = signal<OcNodeKey | null>(null);
  const focusEntry = (key: OcNodeKey, input: 'pointer' | 'keyboard') => {
    if (props.tabNavigation === 'none') directFocus.set(key);
    setActive(key);
    // OcTree.vue uses preventScroll for pointer focus. Selection reveal is a separate opt-in.
    if (input === 'keyboard') ensureVisible(key);
    focus.request(key, input);
  };
  // A hidden selection waits for its ancestors. Once revealed, row moves must not steal the user's scroll.
  let revealed = '';
  effect(() => {
    const sel = selectedKeys();
    const request = props.scrollToSelection && sel.length ? JSON.stringify([sel, props.filter ?? '']) : '';
    if (request === revealed) return;
    revealed = '';
    if (!request || (props.virtualized && viewportH() <= 0)) return;
    const target = plainActive && sel.includes(plainActive) ? plainActive : sel[sel.length - 1]!;
    if (!structure().indexByKey.has(target)) return;
    let stale = false;
    queueMicrotask(() => {
      if (stale) return;
      revealed = request;
      if (props.virtualized) ensureVisible(target);
      else focus.reveal(target);
    });
    return () => { stale = true; };
  });
  const toggleExpanded = (key: OcNodeKey) => {
    if (!isExpandable(key)) return;
    const openKeys = filteredView().openKeys;
    if (openKeys.has(key)) {
      const next = new Set(closedFilterKeys());
      if (!next.delete(key)) next.add(key);
      closedFilterKeys.set(next);
      return;
    }
    props.onExpansionChange?.({ key, expanded: !isExpanded(key) });
  };
  const emitSelectionIntent = (
    key: OcNodeKey, toggle: boolean, input: 'left' | 'middle' | 'right' | 'keyboard', range: boolean,
  ) => {
    const st = structure();
    const resolution = resolveNodeSelection({
      mode: props.selectionMode ?? 'single', orderedEntries: st.entries,
      indexByKey: st.indexByKey, selectedKeys: selectedKeys(), triggerKey: key,
      anchorKey: plainAnchor, toggle, range,
    });
    if (!resolution) return;
    if (input !== 'right' && resolution.movesAnchor) plainAnchor = key;
    props.onSelectionChange?.({ triggerKey: key, selectedKeys: resolution.selectedKeys });
  };
  const handleRowPress = (
    e: { clickCount: number; modifiers: { control: boolean; platform: boolean; shift: boolean } }, key: OcNodeKey,
  ) => {
    if (data().items.get(key)?.disabled) return;
    if (plainRenaming === key || drag.suppressesClick()) return;
    if (e.clickCount >= 2) {
      if ((props.activationMode ?? 'none') === 'double-click') props.onNodeActivate?.({ key });
      return;
    }
    focusEntry(key, 'pointer');
    emitSelectionIntent(key, e.modifiers.control || e.modifiers.platform, 'left', e.modifiers.shift);
    if ((props.activationMode ?? 'none') === 'single-click') props.onNodeActivate?.({ key });
  };
  const handleIconPress = (e: Parameters<typeof handleRowPress>[0], key: OcNodeKey) => {
    if (!isExpandable(key)) { handleRowPress(e, key); return; }
    if (data().items.get(key)?.disabled) return;
    focusEntry(key, 'pointer');
    toggleExpanded(key);
  };
  const onContextAction = (nodeKey: OcNodeKey, actionKey: string) =>
    props.onAction?.({ key: nodeKey, actionKey, source: 'context' });
  const openContextMenu = (key: OcNodeKey, at?: { x: number; y: number }) => {
    const item = data().items.get(key);
    if (!item || item.disabled) return;
    const actions = resolveContextActions(item);
    if (!actions.length) return;
    if (!isSelected(key)) emitSelectionIntent(key, false, 'right', false);
    void Menu.popup(treeActionMenuItems(actions, key, onContextAction), at);
  };
  const beginRename = (key: OcNodeKey) => {
    const item = data().items.get(key);
    if (!item?.renamable || item.disabled) return;
    if (filteredView().active && !structure().indexByKey.has(key)) props.onClearFilter?.();
    // The input ref reads this length synchronously when the row mounts.
    renameDraft.set(item.renameValue ?? item.label);
    setRenaming(key);
    ensureVisible(key);
  };
  const cancelRename = () => { setRenaming(null); renameDraft.set(''); };
  const commitRename = (key: OcNodeKey) => {
    if (plainRenaming !== key) return;
    const name = renameDraft();
    cancelRename();
    props.onRenameCommit?.({ key, name });
  };
  const handleRenameKeyDown = (e: { key: string }, key: OcNodeKey) => {
    if (e.key === 'Enter') commitRename(key);
    else if (e.key === 'Escape') { cancelRename(); focusEntry(key, 'keyboard'); }
  };
  const handleRowKeyDown = createTreeKeyHandler({
    focusable: () => structure(),
    isDisabled: key => Boolean(data().items.get(key)?.disabled),
    isExpandable: key => isExpandable(key),
    isExpanded: key => isExpanded(key),
    onToggle: key => toggleExpanded(key),
    onFocusEntry: key => focusEntry(key, 'keyboard'),
    onBeginRename: key => beginRename(key),
    onOpenMenu: key => openContextMenu(key),
    onSelectActivate: (key, e) => {
      emitSelectionIntent(key, e.modifiers.control || e.modifiers.platform, 'keyboard', e.modifiers.shift);
      if ((props.activationMode ?? 'none') !== 'none') props.onNodeActivate?.({ key });
    },
  });
  const handleRowAuxClick = (e: { button: string; modifiers: { control: boolean; platform: boolean; shift: boolean } }, key: OcNodeKey) => {
    if (e.button !== 'middle' || data().items.get(key)?.disabled) return;
    emitSelectionIntent(key, e.modifiers.control || e.modifiers.platform, 'middle', e.modifiers.shift);
  };
  const handleRowContextMenu = (e: { pagePosition: { x: number; y: number } }, key: OcNodeKey) => {
    openContextMenu(key, e.pagePosition);
  };
  const drag = useTreeDrag({
    data, structure, selectedKeys, pitch, viewportH, scrollTop, row: focus.row,
    scroll: () => scrollRef, dropRule: () => props.dropRule, move: e => props.onMove?.(e),
  });
  const resolveLanding = (keys: readonly OcNodeKey[], landing: OcNodeLanding) =>
    resolveLandingFor(props.dropRule, keys, landing);
  const externalLanding = signal<OcNodeLanding | null>(null);
  const fileEvents = (targetKey: OcNodeKey | null) => !props.externalDrop ? {} : {
    onFileDragEnter() {
      const resolved = resolveLanding([], { targetKey, position: 'inside' });
      externalLanding.set(resolved.allowed ? resolved.landing : null);
      props.onExternalDragState?.(true);
    },
    onFileDragLeave() { externalLanding.set(null); props.onExternalDragState?.(false); },
    async onFileDrop(e: { uris: string[]; pagePosition?: { y: number } }) {
      externalLanding.set(null);
      props.onExternalDragState?.(false);
      let raw: OcNodeLanding = { targetKey, position: 'inside' };
      if (targetKey !== null && e.pagePosition) {
        const owner = data();
        const row = focus.row(targetKey);
        const box = await row?.measure().catch(() => null);
        // A virtual row may be gone or reused for the same path in a reopened project.
        if (!box || focus.row(targetKey) !== row || data() !== owner) return;
        raw = landingFromDragEvent(targetKey, { y: e.pagePosition.y - box.pagePosition.y, height: box.bounds.size.height });
      }
      if (!props.externalDrop || (targetKey !== null && !data().items.has(targetKey))) return;
      // Report a refusal on the actual hovered row, never as a blank-area drop.
      props.onExternalDrop?.({ ...resolveLanding([], raw).landing, payload: e.uris });
    },
  };
  const dragVisualFor = (key: OcNodeKey) => {
    if (externalLanding()?.targetKey === key) return { source: false, before: false, inside: true, after: false };
    const active = drag.active();
    if (!active) return null;
    const landing = drag.landing();
    const position = landing?.targetKey === key ? landing.position : null;
    return {
      source: active.keys.includes(key),
      before: position === 'before', inside: position === 'inside', after: position === 'after',
    };
  };
  const isRootDrop = () => externalLanding()?.targetKey === null || drag.landing()?.targetKey === null;
  // Watcher refreshes replace entry records, not keys. Keep the focused native input mounted.
  const rowFor = (entry: () => OcTreeEntry) => {
    const key = entry().key;
    const tabbable = () => (props.tabNavigation ?? 'roving') === 'roving' && activeKey() === key && !entry().item.disabled;
    const tailParts = () => entry().item.tail ? resolveTreeTailParts(normalizeNodeTail(entry().item.tail!), {
      key, level: entry().level, treeSlots: tailSlots(), indentStep: theme.number('indent-step'),
      tailSlot: tailSlot(), overflowTitle: props.actionOverflowTitle ?? t('app.menu.moreActions'),
    }) : undefined;
    return <OcTreeRow entry={entry()} rowRole={rowRole()}
      selected={isSelected(key)} expandable={isExpandable(key)} expanded={isExpanded(key)}
      childCount={nodeChildCount(structure(), data(), key)} renaming={renamingKey() === key}
      renameDraft={renameDraft()} tabbable={tabbable() || directFocus() === key} virtualized={props.virtualized}
      ariaSelected={props.role !== 'menu' && (props.selectionMode ?? 'single') !== 'none' ? isSelected(key) : false}
      tailParts={tailParts()} actionVisibility={props.actionVisibility} buttonTabindex={tabbable() ? 0 : -1}
      dragVisual={dragVisualFor(key)} onDragPress={e => drag.start(entry(), e)}
      setRowRef={focus.bind(key)} fileEvents={fileEvents(key)}
      onRowPress={e => handleRowPress(e, key)} onRowAuxClick={e => handleRowAuxClick(e, key)}
      onRowKeyDown={e => handleRowKeyDown(e, key)} onRowContextMenu={e => handleRowContextMenu(e, key)}
      onRowFocus={() => setActive(key)} onIconPress={e => handleIconPress(e, key)}
      onRowBlur={() => { if (directFocus() === key) directFocus.set(null); }}
      onAction={k => props.onAction?.({ key, actionKey: k, source: 'inline' })}
      onRenameChange={v => renameDraft.set(v)} onRenameKeyDown={e => handleRenameKeyDown(e, key)}
      onRenameBlur={() => commitRename(key)}
      style={props.virtualized ? { position: 'absolute', top: entry().index * pitch(), left: 0, right: 0 }
        : undefined} />;
  };
  const rows = computed(() => {
    if (!virtual) return structure().entries;
    const maxTop = Math.max(0, structure().entries.length * pitch() - viewportH());
    const start = Math.max(0, Math.floor(Math.min(scrollTop(), maxTop) / pitch()) - VIRTUAL_OVERSCAN_ROWS);
    const count = Math.ceil(viewportH() / pitch()) + VIRTUAL_OVERSCAN_ROWS * 2;
    // Native pointer events continue on the pressed view, even when that row scrolls off screen.
    const entries = structure().entries;
    const visible = entries.slice(start, start + count);
    const source = drag.active()?.source;
    const index = source === undefined ? undefined : structure().indexByKey.get(source);
    if (index !== undefined && (index < start || index >= start + count)) visible.push(entries[index]!);
    return visible;
  });
  const placeholderText = () => props.placeholder
    ?? (filteredView().active ? props.emptyText ?? t('app.menu.filterEmpty') : '');
  const empty = computed(() => structure().entries.length === 0 && !!placeholderText());
  const body = () => empty()
    ? <View style={{ padding: theme.number('space-sm'), alignItems: 'center', justifyContent: 'center' }}>
        <OcText tone="muted" size="sm">{placeholderText()}</OcText>
      </View>
    : <View style={virtual
        ? { position: 'relative', height: structure().entries.length * pitch(), flexDirection: 'column' }
        : { flexDirection: 'column' }}>
        <Each of={rows()} key={entry => entry.key}>{entry => rowFor(entry)}</Each>
      </View>;
  const rootStyle = (): ViewProps['style'] => [{
    position: 'relative' as const, flexDirection: 'column' as const, minWidth: 0, userSelect: 'none' as const,
    width: props.fill ? '100%' : undefined, height: props.fill ? '100%' : undefined,
    outlineWidth: isRootDrop() ? hairline() : undefined, outlineColor: theme.staticColor('border-accent'),
  }, props.style];
  const onRootLayout = (e: { bounds: { size: { width: number; height: number } } }) => {
    viewportH.set(e.bounds.size.height);
    const slots = Math.max(1, Math.floor((e.bounds.size.width - 160) / tailSlot()));
    if (slots !== tailSlots()) tailSlots.set(slots);
  };
  const preview = <Each of={drag.preview() ? [drag.preview()!] : []} key={p => p.source}>{state =>
    <OcTreeDragPreview preview={state()} onCancel={drag.cancel} onClosed={() => drag.preview.set(null)} />
  }</Each>;
  if (props.fill || virtual) {
    return <Scroll testID={props.testID} accessibilityLabel={props.accessibilityLabel}
      ref={(node: ScrollRef | null) => {
        scrollRef = node;
        if (node && typeof props.ref === 'function') props.ref(node);
      }}
      role={props.role ?? 'tree'}
      onLayout={onRootLayout} onScroll={e => { scrollTop.set(e.offset.y); viewportH.set(e.size.height); drag.resolve(); }}
      style={rootStyle()} {...drag.events} {...fileEvents(null)}>{body()}{preview}</Scroll>;
  }
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
    role={props.role ?? 'tree'} onLayout={onRootLayout} style={rootStyle()}
    {...drag.events} {...fileEvents(null)}>{body()}{preview}</View>;
}
