import { cleanup, computed, createAnimatedValue, effect, platform, Scroll, signal, View, windowSize } from 'nsh';
import { currentWindow } from 'nsh/desktop';
import { AppearanceShaderPreview, OcActionBar, OcButton, OcIcon, OcPhaseImage, OcText } from '../../components';
import type { OcActionDefinition, OcActionMenuEntry } from '../../components';
import { t } from '../../foundation';
import { useOcTheme } from '../../theme';
import { OcMotion } from '../../theme/OcMotion';
import { NotificationHistory } from '../notifications';
import type { FrameProps } from './WorkbenchLayout';
import type { ShellCommand, ShellTask } from './ports';
import type { ShellController } from './controller';

export function taskProgress(tasks: readonly ShellTask[]) {
  let total = 0;
  let weights = 0;
  for (const task of tasks) {
    const weight = task.weight && task.weight > 0 && Number.isFinite(task.weight) ? task.weight : 1;
    total += weight * (Number.isFinite(task.progress) ? Math.max(0, Math.min(1, task.progress)) : 0);
    weights += weight;
  }
  return weights ? total / weights : 0;
}

export function menuGroups(shell: ShellController): OcActionDefinition[] {
  const mod = platform.os === 'macos' ? '⌘' : 'Ctrl';
  const project = shell.store.project();
  const tab = shell.current();
  const active = tab && shell.ports.session?.(tab.id);
  const writable = !!tab && tab.mode !== 'diff';
  const editing = shell.route() === 'workbench' || shell.route() === 'collaboration';
  const contributions = editing ? shell.ports.menus?.() : undefined;
  const autoSave = shell.store.state().settings.autoSave;
  const unread = shell.bridge.feedbackUnreadCount?.() ?? 0;
  const updates = shell.bridge.settings;
  const updateState = updates?.installingUpdate ? 'installing' : updates?.updateDownloaded ? 'waitingInstall'
    : updates?.downloadingUpdate ? 'downloading' : updates?.checkingUpdates ? 'checking' : 'check';
  const updateBusy = updateState !== 'check';
  const item = (key: ShellCommand, title: string, icon: string, disabled = false, shortcut?: string[]): OcActionDefinition =>
    ({ key, title: t(title), icon, disabled, shortcut });
  const divider = (key: string): OcActionMenuEntry => ({ type: 'divider', key });
  const group = (key: string, children: OcActionMenuEntry[], badge = 0) => ({
    key, title: t('app.menu.' + key), children, badge: badge || undefined,
    badgeLabel: badge ? t('app.feedback.unreadReplies', { count: badge }) : undefined,
  });
  const files = editing ? [
    divider('file-save'), item('save', 'app.menu.save', 'mdiContentSaveOutline', !tab, [mod, 'S']),
    item('save-as', 'app.menu.saveAs', 'mdiContentSaveOutline', !tab),
    item('save-all', 'app.menu.saveAll', 'mdiContentSaveOutline', !tab),
    item('auto-save', autoSave ? 'app.menu.disableAutoSave' : 'app.menu.enableAutoSave',
      autoSave ? 'mdiContentSaveOffOutline' : 'mdiContentSaveOutline'),
  ] : [];
  const edits = editing ? [
    item('undo', 'app.menu.undo', 'mdiUndoVariant', !writable || !active?.canUndo, [mod, 'Z']),
    item('redo', 'app.menu.redo', 'mdiRedoVariant', !writable || !active?.canRedo,
      platform.os === 'macos' ? ['⇧', mod, 'Z'] : [mod, 'Y']),
    ...(contributions?.edit?.items ?? []), divider('edit-settings'),
  ] : [];
  return [
    group('file', [
      item('new', project ? 'app.menu.closeAndNewProject' : 'app.menu.newProject', 'mdiFolderPlusOutline', false, [mod, 'N']),
      divider('file-open'),
      item('open-project', 'sidebar.openProject', 'mdiFolderOpenOutline', !shell.bridge.chooseFolder),
      item('open-file', 'app.menu.openFile', 'mdiFileMultipleOutline', !shell.ports.openFile),
      item('close-project', 'app.menu.closeProjectFolder', 'mdiCompassOutline', !project),
      ...files,
      ...(contributions?.file?.items ?? []),
    ]),
    group('edit', [...edits, item('settings', 'settings.title', 'mdiCogOutline')]),
    group('view', [
      ...(contributions?.view?.items ?? []),
      item('sidebar', shell.sidebarVisible() ? 'app.shell.collapseSidebar' : 'app.shell.expandSidebar',
        shell.sidebarVisible() ? 'mdiArrowCollapseLeft' : 'mdiArrowExpandRight'),
      item('bottom', shell.bottomVisible() ? 'app.shell.collapseBottomPanel' : 'app.shell.expandBottomPanel',
        shell.bottomVisible() ? 'mdiChevronDown' : 'mdiChevronUp'),
      divider('view-window'),
      item('fullscreen', shell.fullscreen() ? 'app.shell.exitFullscreen' : 'app.shell.enterFullscreen',
        shell.fullscreen() ? 'mdiFullscreenExit' : 'mdiFullscreen', false, ['F11']),
    ]),
    group('help', [
      { ...item('updates', 'app.updater.' + updateState, 'mdiRefresh', updateBusy),
        disabledReason: updateBusy ? updates?.updateMessage : undefined },
      ...(contributions?.help?.items ?? []), divider('help-feedback'),
      item('feedback', 'app.menu.sendFeedback', 'mdiPencilOutline'),
      { ...item('history', 'app.menu.viewFeedback', 'mdiFormatListBulletedSquare'), badge: unread || undefined,
        badgeLabel: unread ? t('app.feedback.unreadReplies', { count: unread }) : undefined },
      divider('help-about'), item('about', 'app.menu.aboutOpenCard', 'mdiHelpCircleOutline'),
    ], unread),
  ];
}

function owns(entries: readonly OcActionMenuEntry[], key: string): boolean {
  return entries.some(item => item.key === key || (item.type !== 'divider' && !!item.children
    && owns(typeof item.children === 'function' ? item.children() : item.children, key)));
}

function WindowsCaption() {
  const theme = useOcTheme();
  const win = currentWindow();
  const paths = {
    minimize: 'M2 11h20v2H2z',
    maximize: 'M2 2h20v20H2zM4 4v16h16V4z',
    restore: 'M6 2h16v16h-4v4H2V6h4zM8 4v2h10v10h2V4zM4 8v12h12V8z',
    close: 'M2 3.5 3.5 2 12 10.5 20.5 2 22 3.5 13.5 12 22 20.5 20.5 22 12 13.5 3.5 22 2 20.5 10.5 12z',
  };
  return <View style={{ flexDirection: 'row', gap: 4, flexShrink: 0 }}>
    {(['minimize', 'maximize', 'close'] as const).map(control => {
      const action = () => control === 'maximize' && win.state()?.mode === 'maximized' ? 'restore' : control;
      const hover = signal(false);
      const closing = () => hover() && control === 'close';
      return <View desktop={{ windowControl: control }} accessibilityLabel={t('app.shell.' + action())}
        onMouseEnter={() => hover.set(true)} onMouseLeave={() => hover.set(false)}
        style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 4,
          backgroundColor: closing() ? theme.color('bg-danger-subtle') : hover() ? theme.color('bg-hover') : 'transparent' }}>
        <OcIcon path={paths[action()]} size={12} color={closing() ? theme.color('fg-danger') : theme.color('fg-default')} />
      </View>;
    })}
  </View>;
}

export function ShellTitleBar(props: FrameProps) {
  const { shell } = props;
  const theme = useOcTheme();
  const tasks = computed(() => shell.bridge.tasks?.() ?? []);
  const shaderOpacity = createAnimatedValue(0);
  effect(() => {
    const active = tasks().length > 0;
    if (!active) queueMicrotask(() => { if (!tasks().length) shell.taskOpen.set(false); });
    const duration = theme.duration(theme.number('duration'));
    if (!duration) { shaderOpacity.set(active ? 1 : 0); return; }
    void shaderOpacity.timing(active ? 1 : 0, { duration, easing: OcMotion.ease });
  });
  let taskTimer: ReturnType<typeof setTimeout> | undefined;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const showTasks = () => { if (taskTimer) clearTimeout(taskTimer); shell.taskOpen.set(!!tasks().length); };
  const hideTasks = () => {
    clearTimeout(taskTimer);
    taskTimer = setTimeout(() => shell.taskOpen.set(false), 120);
  };
  const showNotices = () => { if (noticeTimer) clearTimeout(noticeTimer); shell.noticeOpen.set(true); };
  const hideNotices = () => {
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => shell.noticeOpen.set(false), 120);
  };
  cleanup(() => { if (taskTimer) clearTimeout(taskTimer); if (noticeTimer) clearTimeout(noticeTimer); });
  const choose = (key: string) => {
    const owner = Object.values(shell.ports.menus?.() ?? {}).find(group => group && owns(group.items, key));
    if (owner) return owner.select(key);
    shell.command(key as ShellCommand);
  };
  const tasksProgress = () => taskProgress(tasks());
  const latest = () => shell.notifications.latest();
  return <View testID="shell-titlebar" desktop={{ windowDrag: true }} style={{
    position: 'relative', height: 40, flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingLeft: platform.os === 'macos' ? 78 : 8, paddingRight: 8, zIndex: theme.number('z-shell-floating-control'),
  }}>
    <AppearanceShaderPreview progress={tasksProgress()} style={{ position: 'absolute', left: 0, right: 0, top: 0,
      bottom: 0, opacity: shaderOpacity }} />
    <View ref={shell.anchor('shell.titlebar-menus')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'), flexShrink: 0 }}>
      <OcButton testID="toggle-sidebar" ref={shell.anchor('shell.sidebar-toggle')} iconOnly iconSize="sm"
        icon={shell.sidebarVisible() ? 'mdiArrowCollapseLeft' : 'mdiArrowExpandRight'}
        accessibilityLabel={t(shell.sidebarVisible() ? 'app.shell.collapseSidebar' : 'app.shell.expandSidebar')}
        onPress={() => shell.command('sidebar')} />
      <OcActionBar menubar items={menuGroups(shell)} overflow="none" size="md" onSelect={e => choose(e.key)} />
    </View>
    <View ref={shell.anchor('shell.titlebar-tasks')} focusable={tasks().length > 0} onMouseEnter={showTasks} onMouseLeave={hideTasks}
      onFocusIn={showTasks} onFocusOut={hideTasks} desktop={{ windowDrag: !tasks().length }}
      style={{ position: 'absolute', left: '50%', transform: [{ translateX: -27.3 }], width: 54.6, height: 40,
        alignItems: 'center', justifyContent: 'center', minWidth: 0 }}>
      {tasks().length ? <OcText bold>OpenCard</OcText> : <OcPhaseImage logo={false} direction="reverse" durationMs={12000} alt="OpenCard"
        style={{ width: 54.6, height: 18.2 }} />}
    </View>
    <View style={{ flex: 1 }} />
    {!!latest() && <View ref={shell.anchor('shell.titlebar-notices')} focusable role="button"
      accessibilityLabel={latest()!.message} onPress={() => showNotices()} onMouseEnter={showNotices}
      onMouseLeave={hideNotices} onFocusIn={showNotices} onFocusOut={hideNotices}
      style={{ position: 'relative', minWidth: 0, maxWidth: Math.min(windowSize().width * 0.36, 420), flexShrink: 1,
        paddingHorizontal: theme.number('space-xs') }}>
      <OcText size="sm" tone="muted" truncate>{latest()!.message}</OcText>
      {shell.noticeOpen() && <View onMouseEnter={showNotices} onMouseLeave={hideNotices} testID="shell-history"
        style={{ position: 'absolute', top: 32, right: 0, minWidth: Math.min(280, Math.max(0, windowSize().width - 16)),
          maxWidth: Math.min(420, Math.max(0, windowSize().width - 16)),
          maxHeight: 360, padding: theme.number('space-xs'), backgroundColor: theme.color('bg-raised'),
          zIndex: theme.number('z-popover'), borderRadius: theme.number('radius-surface'), boxShadow: theme.token('shadow-lg') }}>
        <NotificationHistory store={shell.notifications} />
      </View>}
    </View>}
    <OcButton iconOnly iconSize="sm" icon={shell.fullscreen() ? 'mdiFullscreenExit' : 'mdiFullscreen'}
      accessibilityLabel={t(shell.fullscreen() ? 'app.shell.exitFullscreen' : 'app.shell.enterFullscreen')}
      onPress={() => shell.command('fullscreen')} />
    {platform.os !== 'macos' && <WindowsCaption />}
    {shell.taskOpen() && tasks().length > 0 && <View onMouseEnter={showTasks} onMouseLeave={hideTasks}
      style={{ position: 'absolute', top: 40, left: '50%',
        transform: [{ translateX: -Math.min(320, Math.max(0, windowSize().width - 16)) / 2 }],
        width: Math.min(320, Math.max(0, windowSize().width - 16)), maxHeight: 360, padding: theme.number('space-sm'),
        borderRadius: theme.number('radius-surface'), backgroundColor: theme.color('bg-raised'),
        boxShadow: theme.token('shadow-lg'), zIndex: theme.number('z-popover') }}>
      <Scroll style={{ maxHeight: 344 }}>{tasks().map(task => {
        const progress = Math.round(taskProgress([task]) * 100);
        return <View style={{ gap: theme.number('space-2xs'), paddingVertical: theme.number('space-2xs') }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs') }}>
            <OcText truncate style={{ flex: 1 }}>{task.title}</OcText>
            <OcText numeric size="sm">{progress}%</OcText>
            {task.cancel && <OcButton icon="mdiClose" iconOnly size="sm" accessibilityLabel={t('app.shell.cancelTask')}
              onPress={task.cancel} />}
          </View>
          <View role="progressbar" accessibilityValue={{ min: 0, max: 100, now: progress }}
            style={{ height: 3, overflow: 'hidden', backgroundColor: theme.color('bg-hover') }}>
            <View style={{ width: `${progress}%`, height: 3, backgroundColor: theme.color('accent') }} />
          </View>
        </View>;
      })}</Scroll>
    </View>}
  </View>;
}
