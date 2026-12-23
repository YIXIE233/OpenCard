import { computed, Scroll, signal, untracked, View } from 'nsh';
import type { ViewRef } from 'nsh';
import { OcButton, OcContextMenu, OcIcon, OcText, useOcContextMenu } from '../../components';
import { t } from '../../foundation';
import { hairline, useOcTheme } from '../../theme';
import type { EditorTab } from '../app-state';
import type { EditorSlot } from './ports';
import { shellText } from './WorkbenchLayout';
import type { FrameProps } from './WorkbenchLayout';

interface PaneProps extends FrameProps { pane: number }

function TabBar(props: PaneProps) {
  const { shell, pane } = props;
  const theme = useOcTheme();
  const menu = useOcContextMenu();
  const { store } = shell;
  const target = signal('');
  const state = () => store.workspace().panes[pane];
  const select = (id: string) => store.tabs({ kind: 'activate', id }, pane);
  const renderTab = (tab: EditorTab) => {
    const { id, pinned } = tab;
    let node: ViewRef | null = null;
    const active = () => state()?.active === id;
    const dirty = () => shell.ports.session?.(id)?.dirty;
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
      return state()?.tabs.find(item => item.id === value.tab && item.id !== id && !!item.pinned === !!pinned);
    };
    return <View testID={'tab:' + pane + ':' + id} ref={r => { node = r; }}
      dragValue={{ pane, tab: id }} canDrop={value => !!dragged(value)}
      onDragOver={() => target.set(id)} onDragLeave={() => target.set('')}
      onDrop={event => {
        target.set('');
        const from = dragged(event.value);
        if (from) store.tabs({ kind: 'reorder', id: from.id, target: id }, pane);
      }}
      onAuxClick={event => { if (event.button === 'middle') close(); }}
      onContextMenu={event => menu.trigger(event, options, action)}
      style={{ flexDirection: 'row', alignItems: 'center', maxWidth: 220, gap: theme.number('space-2xs'),
        paddingHorizontal: theme.number('space-xs'), borderLeftWidth: hairline(),
        borderLeftColor: target() === id ? theme.staticColor('accent') : theme.staticColor('border-muted'),
        backgroundColor: active() ? theme.color('bg-surface') : undefined,
        borderTopWidth: 2, borderTopColor: active() ? theme.staticColor('accent') : 'transparent' }}>
      <View testID={'activate:' + pane + ':' + id} focusable role="button"
        accessibilityLabel={tab.title} accessibilityState={{ selected: active() }}
        onPress={() => select(id)} captureKeys={['enter', 'space', 'shift+f10']}
        onKeyDown={event => { if (event.key === 'F10') menu.triggerAt(node, options, action); else select(id); }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'), flexShrink: 1, height: 32 }}>
        {pinned && <OcIcon name="mdiPin" size="sm" />}
        <OcText truncate size="sm" tone={active() ? 'default' : 'muted'}>{tab.title}</OcText>
        {dirty() && <OcText testID={'dirty:' + pane + ':' + id} tone="accent">●</OcText>}
      </View>
      <OcButton iconOnly icon="mdiClose" size="sm" accessibilityLabel={t('sidebar.closeEditor')}
        testID={'close:' + pane + ':' + id} onPress={close} />
    </View>;
  };
  return <View style={{ flexDirection: 'row', height: 36, alignItems: 'center',
    backgroundColor: theme.backdrop() ? 'transparent' : theme.color('bg-base', 0.4) }}>
    <Scroll horizontal style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>{state()?.tabs.map(renderTab)}</View>
    </Scroll>
    <OcButton iconOnly icon="mdiViewSplitVertical" size="sm" testID={'split:' + pane}
      accessibilityLabel={shellText('拆分编辑器', 'Split Editor')} disabled={!state()?.active}
      onPress={() => store.tabs({ kind: 'split', id: state()!.active, direction: 'vertical' }, pane)} />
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
    <TabBar shell={shell} pane={pane} />
    <Stage shell={shell} pane={pane} />
  </View>;
}
