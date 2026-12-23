import { signal, View, windowSize } from 'nsh';
import { OcButton, OcDock, OcFieldInput, OcResizeHandle, OcText, OcTree } from '../../components';
import { getLocale, t } from '../../foundation';
import { hairline, useOcTheme } from '../../theme';
import { LogViewer } from '../logging';
import { NetworkPolicyBadge } from '../network-resources';
import { TipBar } from '../tips';
import { EditorPaneView } from './EditorPane';
import { Explorer } from './Explorer';
import { shellText, WorkbenchLayout } from './WorkbenchLayout';
import type { FrameProps } from './WorkbenchLayout';

function SplitStage(props: FrameProps) {
  const { shell } = props;
  const { store } = shell;
  const size = signal({ width: 0, height: 0 });
  const ratio = signal<number | undefined>(undefined);
  const ws = store.workspace;
  const vertical = () => ws().split === 'vertical';
  const span = () => Math.max(1, (vertical() ? size().width : size().height) - 8);
  const split = () => ws().panes.length === 2;
  const preview = () => span() * (ratio() ?? ws().ratio);
  return <View testID="split-stage" onLayout={event => size.set(event.bounds.size)}
    style={{ flex: 1, minHeight: 0, minWidth: 0, flexDirection: vertical() ? 'row' : 'column' }}>
    <View style={{ flex: split() ? undefined : 1, minHeight: 0, minWidth: 0,
      width: split() && vertical() ? preview() : undefined, height: split() && !vertical() ? preview() : undefined }}>
      <EditorPaneView pane={0} shell={shell} />
    </View>
    {split() && <>
      <OcResizeHandle orientation={ws().split} minimum={span() * 0.2} maximum={span() * 0.8} value={preview()}
        label={shellText('调整编辑器分栏', 'Resize split editors')} testID="pane-resize"
        onUpdateValue={value => ratio.set(value / span())} onResizeCancel={() => ratio.set(undefined)}
        onResizeEnd={({ value }) => {
          const fraction = value / span();
          store.updateWorkspace(state => ({ ...state, ratio: fraction }));
          ratio.set(undefined);
        }} />
      <EditorPaneView pane={1} shell={shell} />
    </>}
  </View>;
}

function InspectorStage(props: FrameProps) {
  const { shell } = props;
  const layout = shell.layout;
  const { ports, store } = shell;
  const width = signal(0);
  const extent = () => layout().inspectorCollapsed ? 0 : Math.min(layout().inspectorWidth, Math.max(220, width() * 0.55));
  const inspectorLabel = () => shellText('检查器', 'Inspector');
  const content = () => ports.inspector?.(shell.current()) ??
    <View style={{ padding: 12, gap: 8 }}>
      <OcText bold>{inspectorLabel()}</OcText>
      <OcText tone="muted">{shell.current()?.path || t('app.editorEmpty.title')}</OcText>
    </View>;
  return <View onLayout={event => width.set(event.bounds.size.width)}
    style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
    <View style={{ flex: 1, minHeight: 0, minWidth: 0, marginRight: extent() ? extent() + 8 : 0 }}>
      <SplitStage shell={shell} />
    </View>
    {!layout().inspectorCollapsed && <OcDock side="right" testID="inspector" extent={extent()} collapsedExtent={0}
      minExtent={220} maxExtent={Math.max(220, Math.min(620, width() * 0.55))} expandDragThreshold={52} collapseDragThreshold={52}
      stageWidth={width()} responsiveMinStageWidth={440} floatingGap={4} splitGap={8}
      topSize={layout().inspectorSplit} topMinHeight={80} bottomMinHeight={64}
      widthLabel={inspectorLabel()} splitLabel={t('app.shell.resizeSidebarLists')}
      top={content()} bottom={ports.inspectorBottom?.(shell.current())}
      onUpdateExtent={value => store.updateLayout(value ? { inspectorWidth: value } : { inspectorCollapsed: true })}
      onUpdateTopSize={inspectorSplit => store.updateLayout({ inspectorSplit })} onToggleCollapse={() => shell.command('inspector')} />}
  </View>;
}

export function BottomPanel(props: FrameProps) {
  const { shell } = props;
  const theme = useOcTheme();
  const layout = shell.layout;
  const { ports, store } = shell;
  const filter = signal('');
  const expanded = signal<string[]>([]);
  const preview = signal<number | undefined>(undefined);
  const min = () => Math.floor((windowSize().height - 72) * 0.2);
  const max = () => Math.floor((windowSize().height - 72) * 0.5);
  const height = () => Math.min(max(), Math.max(min(), preview() ?? layout().bottomHeight));
  const issues = () => ports.issues?.();
  const output = () => layout().bottomTab === 'output';
  return <View ref={shell.anchor('shell.bottom-panel')} testID="bottom-panel"
    onMouseEnter={shell.expandBottom} onMouseLeave={shell.leaveBottom} onFocusIn={shell.expandBottom}
    onFocusOut={shell.leaveBottom}
    style={{ height: height(), backgroundColor: theme.color('bg-surface'), paddingHorizontal: theme.number('space-sm') }}>
    <OcResizeHandle value={height()} minimum={min()} maximum={max()} direction="reverse"
      label={t('app.shell.resizeBottomPanel')} onUpdateValue={preview.set} onResizeCancel={() => preview.set(undefined)}
      onResizeEnd={({ value }) => { store.updateLayout({ bottomHeight: value }); preview.set(undefined); }} />
    <View style={{ flexDirection: 'row', gap: theme.number('space-xs'), alignItems: 'center' }}>
      <OcButton active={!output()} size="sm" label={t('app.problems.tab') + ' ' + (issues()?.items.size ?? 0)}
        onPress={() => store.updateLayout({ bottomTab: 'issues' })} />
      <OcButton active={output()} size="sm" label={t('app.problems.outputTab')}
        onPress={() => store.updateLayout({ bottomTab: 'output' })} />
      <View style={{ flex: 1 }} />
      {!output() && <OcFieldInput placeholder={t('app.problems.filter')} size="sm" value={filter()} onChange={filter.set} />}
      <OcButton iconOnly icon="mdiPin" active={layout().bottomPinned} size="sm"
        accessibilityLabel={t(layout().bottomPinned ? 'app.shell.unpinBottomPanel' : 'app.shell.pinBottomPanel')}
        onPress={() => store.updateLayout({ bottomPinned: !layout().bottomPinned, bottomCollapsed: false })} />
      <OcButton iconOnly icon="mdiChevronDown" size="sm" accessibilityLabel={t('app.shell.collapseBottomPanel')}
        onPress={() => shell.command('bottom')} />
    </View>
    {output() ? <LogViewer onCopyEntry={(_, text) => shell.bridge.copyText?.(text)} />
      : issues()?.items.size ? <OcTree fill data={issues()!} filter={filter()} expandedKeys={expanded()}
        onExpansionSync={event => expanded.set(event.expandedKeys)} activationMode="double-click"
        onExpansionChange={e => expanded.set(e.expanded ? [...expanded(), e.key] : expanded().filter(key => key !== e.key))}
        onNodeActivate={event => ports.navigateIssue?.(event.key)} />
      : <OcText tone="subtle">{t('app.problems.empty')}</OcText>}
  </View>;
}

function StatusBar(props: FrameProps) {
  const { shell } = props;
  const theme = useOcTheme();
  const session = () => shell.current() && shell.ports.session?.(shell.current()!.id);
  const layout = shell.layout;
  const settings = () => shell.store.state().settings;
  return <View testID="status-bar" style={{
    flexDirection: 'row', height: 30, alignItems: 'center', gap: theme.number('space-xs'),
    borderTopWidth: hairline(), borderColor: theme.color('border-muted'), paddingHorizontal: theme.number('space-xs'),
  }}>
    <View onMouseEnter={shell.expandBottom} onMouseLeave={shell.leaveBottom}>
      <OcButton iconOnly icon={shell.bottomVisible() ? 'mdiChevronDown' : 'mdiChevronUp'} size="sm" testID="toggle-bottom"
        accessibilityLabel={t(layout().bottomCollapsed ? 'app.shell.expandBottomPanel' : 'app.shell.collapseBottomPanel')}
        onPress={() => shell.command('bottom')} />
    </View>
    {!!shell.ports.branch?.() && <OcButton size="sm" icon="mdiSourceBranch" label={shell.ports.branch?.()}
      onPress={() => shell.command('collaboration')} />}
    <View style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
      {shell.tips.visible() && <TipBar store={shell.tips} onDismiss={() => {
        const tip = shell.tips.current();
        if (tip) shell.store.dismissTip(tip);
      }} />}
    </View>
    {session()?.line !== undefined && <OcText size="sm" numeric testID="cursor-position">
      {shellText('行 ', 'Ln ') + session()!.line + shellText('，列 ', ', Col ') + (session()?.column ?? 1)}
    </OcText>}
    {windowSize().width >= 1000 && <View focusable role="button" onPress={() => shell.command('network')}>
      <NetworkPolicyBadge policy={{ mode: settings().networkMode, allowedHosts: settings().allowedHosts }} />
    </View>}
    <OcButton size="sm" label={getLocale()} onPress={() => shell.command('settings')} />
    <OcButton size="sm" iconOnly icon="mdiBellOutline" accessibilityLabel={shellText('通知', 'Notifications')}
      onPress={() => shell.command('notifications')} />
    <OcButton testID="toggle-inspector" size="sm" iconOnly icon="mdiDockRight" active={!layout().inspectorCollapsed}
      accessibilityLabel={shellText('检查器', 'Inspector')} onPress={() => shell.command('inspector')} />
  </View>;
}

export function WorkbenchShell(props: FrameProps) {
  const { shell } = props;
  return <WorkbenchLayout shell={shell} sidebar={shell.ports.gitVisible?.() ? shell.ports.gitPanel?.() : <Explorer shell={shell} />}>
    <View testID="workbench" style={{ flex: 1, minHeight: 0 }}>
      <InspectorStage shell={shell} />
      {shell.bottomVisible() && <BottomPanel shell={shell} />}
      <StatusBar shell={shell} />
    </View>
  </WorkbenchLayout>;
}
