import { computed, Scroll, signal, untracked, View } from 'nsh';
import type { ViewRef } from 'nsh';
import { createFilterMatcher, OcButton, OcContextMenu, OcIcon, OcRow, OcText, useOcContextMenu } from '../../components';
import { t } from '../../foundation';
import { hairline, useOcTheme } from '../../theme';
import type { EditorTab } from '../app-state';
import { detachedCard } from '../app-state';
import { resolveEditorType } from '../workspace';
import type { EditorSlot } from './ports';
import { shellText } from './WorkbenchLayout';
import type { FrameProps } from './WorkbenchLayout';

interface PaneProps extends FrameProps { pane: number }

function editorTitle(tab: EditorTab) {
  if (tab.editorId === 'package-manager') return t('packageManager.title');
  const name = tab.editorId === 'card-designer' ? tab.title.replace(/\.ocdocument$/i, '') : tab.title;
  if (!detachedCard(tab)) return name;
  return t(tab.path ? 'sidebar.editorTitles.external' : 'sidebar.editorTitles.draft', { name });
}

// One set of editor actions: the sidebar lists sessions, split bars list the copies in each pane.
export function EditorTabs(props: FrameProps & { pane?: number; filter?: string }) {
  const { shell } = props;
  const sidebar = props.pane === undefined;
  const theme = useOcTheme();
  const menu = useOcContextMenu();
  const { store } = shell;
  const target = signal('');
  const hover = signal('');
  const focus = signal('');
  const split = () => store.workspace().panes.length > 1;
  const group = () => store.workspace().panes[props.pane ?? store.workspace().activePane];
  const visible = computed(() => {
    if (!sidebar) return group()?.tabs ?? [];
    const matches = createFilterMatcher(props.filter ?? '');
    return matches ? shell.allTabs().filter(tab => matches(editorTitle(tab))) : shell.allTabs();
  });
  const refs = new Map<string, ViewRef>();
  const move = (id: string, key: string) => {
    const items = visible();
    const index = items.findIndex(t => t.id === id);
    const next = key === 'Home' ? 0 : key === 'End' ? items.length - 1 : index + (key === 'ArrowDown' ? 1 : -1);
    const node = refs.get(items[(next + items.length) % items.length]?.id ?? '');
    node?.focus();
    node?.reveal();
  };
  const renderTab = (tab: EditorTab) => {
    const { id, pinned } = tab;
    const { panes, activePane } = store.workspace();
    const contains = (p: typeof panes[number]) => p.tabs.some(item => item.id === id);
    const pane = props.pane ?? (contains(panes[activePane]!) ? activePane : panes.findIndex(contains));
    const suffix = (sidebar && split() ? 'opened' : pane) + ':' + id;
    let node: ViewRef | null = null;
    const active = () => group()?.active === id;
    const splitTitle = () => detachedCard(tab) || tab.editorId === 'package-manager' ? editorTitle(tab) : tab.title;
    const dirty = () => shell.ports.session?.(id)?.dirty;
    const select = () => {
      shell.activateTab(id, pane);
      // GTK pointer activation can leave focus on the old project-tree row.
      // The workspace update replaces this list's rows; use the new ref.
      if (sidebar) queueMicrotask(() => refs.get(id)?.focus());
    };
    const close = () => void shell.closeTab(id, pane);
    const options = () => [
      { key: 'close', title: t('sidebar.closeEditor'), icon: 'mdiClose' },
      { key: 'others', title: shellText('关闭其他标签页', 'Close Others') },
      { key: 'right', title: shellText('向右拆分', 'Split Right'), icon: 'mdiViewSplitVertical' },
      { key: 'down', title: shellText('向下拆分', 'Split Down'), icon: 'mdiViewSplitHorizontal' },
      { key: 'pin', title: pinned ? shellText('取消固定', 'Unpin') : shellText('固定', 'Pin'), icon: 'mdiPin' },
    ];
    const action = (key: string) => {
      if (key === 'close') close();
      else if (key === 'others') void shell.closeTab(id, pane, true);
      else if (key === 'pin') store.tabs({ kind: 'pin', id }, pane);
      else if (key === 'right' || key === 'down') {
        store.tabs({ kind: 'split', id, direction: key === 'right' ? 'vertical' : 'horizontal' }, pane);
      }
    };
    const dragged = (value: unknown) => {
      if (!value || typeof value !== 'object' || !('tab' in value) || !('pane' in value) || value.pane !== pane) return;
      return store.workspace().panes[pane]?.tabs.find(item => item.id === value.tab && item.id !== id && !!item.pinned === !!pinned);
    };
    const { icon, iconTone } = resolveEditorType(tab.path || tab.title, store.project());
    const closeButton = () => <OcButton iconOnly icon="mdiClose" size="sm" accessibilityLabel={t('sidebar.closeEditor')}
      testID={'close:' + suffix} onPress={close} />;
    return <View testID={sidebar ? 'opened:' + id : 'tab:' + suffix} ref={r => { node = r; }}
      dragValue={{ pane, tab: id }} canDrop={value => !!dragged(value)}
      onDragOver={() => target.set(id)} onDragLeave={() => target.set('')}
      onDrop={event => {
        target.set('');
        const from = dragged(event.value);
        if (from) store.tabs({ kind: 'reorder', id: from.id, target: id }, pane);
      }}
      onAuxClick={event => { if (event.button === 'middle') close(); }}
      onContextMenu={event => menu.trigger(event, options, action)}
      onMouseEnter={() => hover.set(id)} onMouseLeave={() => hover.set('')}
      onFocusIn={() => focus.set(id)} onFocusOut={() => focus.set('')}
      style={sidebar ? { paddingBottom: theme.number('space-2xs'),
        backgroundColor: target() === id ? theme.color('bg-accent-subtle') : undefined }
        : { flexDirection: 'row', alignItems: 'center', maxWidth: 220, gap: theme.number('space-2xs'),
          paddingHorizontal: theme.number('space-xs'), borderLeftWidth: hairline(),
          borderLeftColor: target() === id ? theme.staticColor('accent') : theme.staticColor('border-muted'),
          backgroundColor: active() ? theme.color('bg-surface') : undefined,
          borderTopWidth: 2, borderTopColor: active() ? theme.staticColor('accent') : 'transparent' }}>
      {sidebar ? <OcRow testID={'activate:' + suffix} role="option" selected={active()} focusable
        ref={r => { if (r) refs.set(id, r); else refs.delete(id); }}
        accessibilityLabel={editorTitle(tab)} onPress={select}
        captureKeys={['enter', 'space', 'shift+f10', 'up', 'down', 'home', 'end']}
        onKeyDown={event => {
          if (event.key === 'F10') menu.triggerAt(node, options, action);
          else if (['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key)) move(id, event.key);
          else if (event.key === 'Enter' || event.key === ' ') select();
        }}
        leading={<OcIcon name={icon} tone={iconTone} size="md" />}
        title={<View style={{ flexDirection: 'row', alignItems: 'center', minWidth: 0 }}>
          {pinned && <OcIcon name="mdiPin" size="sm" />}
          <OcText truncate style={{ flexShrink: 1 }}>{editorTitle(tab)}</OcText>
          {dirty() && <OcText testID={'dirty:' + suffix}> *</OcText>}
        </View>}
        append={<>
          {!split() && active() && (hover() === id || focus() === id) &&
            <OcButton iconOnly icon="mdiViewSplitVertical" size="sm" testID="split:0"
              accessibilityLabel={shellText('拆分编辑器', 'Split Editor')} onPress={() => action('right')} />}
          {(active() || hover() === id || focus() === id) && closeButton()}
        </>} /> : <>
        <View testID={'activate:' + suffix} focusable role="button"
          accessibilityLabel={splitTitle()} accessibilityState={{ selected: active() }}
          onPress={select} captureKeys={['enter', 'space', 'shift+f10']}
          onKeyDown={event => { if (event.key === 'F10') menu.triggerAt(node, options, action); else select(); }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'), flexShrink: 1, height: 32 }}>
          {pinned && <OcIcon name="mdiPin" size="sm" />}
          <OcText truncate size="sm" tone={active() ? 'default' : 'muted'}>{splitTitle()}</OcText>
          {dirty() && <OcText testID={'dirty:' + suffix} tone="accent">●</OcText>}
        </View>
        {closeButton()}
      </>}
    </View>;
  };
  if (sidebar) return <Scroll role="listbox" testID="opened-editors" style={{ flex: 1, minHeight: 0 }}>
    {visible().length ? visible().map(renderTab)
      : <OcText tone="subtle" size="sm">{t(props.filter?.trim() ? 'app.menu.filterEmpty' : 'sidebar.noOpenedEditors')}</OcText>}
    <OcContextMenu menu={menu} />
  </Scroll>;
  return <View testID={'tab-bar:' + props.pane} style={{ flexDirection: 'row', height: 36, alignItems: 'center',
    backgroundColor: theme.backdrop() ? 'transparent' : theme.color('bg-base', 0.4) }}>
    <Scroll horizontal style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>{visible().map(renderTab)}</View>
    </Scroll>
    <OcButton iconOnly icon="mdiViewSplitVertical" size="sm" testID={'split:' + props.pane}
      accessibilityLabel={shellText('拆分编辑器', 'Split Editor')} disabled={!group()?.active}
      onPress={() => store.tabs({ kind: 'split', id: group()!.active, direction: 'vertical' }, props.pane)} />
    <OcContextMenu menu={menu} />
  </View>;
}

function Stage(props: PaneProps) {
  const { shell, pane } = props;
  const { store, ports, bridge } = shell;
  const theme = useOcTheme();
  const identity = computed(() => {
    const group = store.workspace().panes[pane];
    const tab = group?.tabs.find(t => t.id === group.active);
    return tab ? JSON.stringify([store.project(), tab.id, tab.editorId, tab.mode, tab.path]) : '';
  });
  const render = () => {
    if (!identity()) return null;
    const group = untracked(store.workspace).panes[pane];
    const tab = group?.tabs.find(t => t.id === group.active);
    if (!tab) return null;
    const Editor = bridge.editors?.[tab.editorId] ?? bridge.editors?.['unsupported-file'];
    if (!Editor) return <OcText tone="muted" testID={'unmounted:' + pane}>{tab.title}</OcText>;
    const slot: EditorSlot = {
      pane, tab, project: untracked(store.project), tutorials: shell.tutorials, anchor: shell.anchor,
      open: path => void shell.openFile(path), session: () => ports.session?.(tab.id),
      command: action => void shell.run(() => shell.editor(action, tab)),
    };
    return <Editor {...slot} />;
  };
  const kind = () => store.project() ? 'app.editorEmpty.' : 'app.workbenchEmpty.';
  return <View testID={'editor:' + pane} style={{ flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden',
    borderRadius: theme.number('radius-surface') }}>
    {identity() ? render() : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: theme.number('space-xs') }}>
      <OcIcon name={store.project() ? 'mdiFileOutline' : 'mdiFolderOpenOutline'} size="lg" />
      <OcText bold size="lg">{t(kind() + 'title')}</OcText>
      <OcText tone="subtle" style={{ maxWidth: 360 }}>{t(kind() + 'subtitle')}</OcText>
      {!store.project() && <OcButton variant="outline" icon="mdiFolderOpenOutline" size="lg"
        label={t('sidebar.openProject')} onPress={() => shell.command('open-project')} />}
    </View>}
  </View>;
}
export function EditorPaneView(props: PaneProps) {
  const { shell, pane } = props;
  const theme = useOcTheme();
  const activate = () => {
    const ws = shell.store.workspace();
    if (ws.activePane !== pane && ws.panes[pane]) shell.store.updateWorkspace(current => ({ ...current, activePane: pane }));
  };
  return <View testID={'pane:' + pane} onFocusIn={activate} onMouseUp={activate}
    style={{ flex: 1, minHeight: 0, minWidth: 0,
      backgroundColor: theme.backdrop() ? 'transparent' : theme.color('bg-surface'), overflow: 'hidden' }}>
    {shell.store.workspace().panes.length > 1 && <EditorTabs shell={shell} pane={pane} />}
    <Stage shell={shell} pane={pane} />
  </View>;
}
