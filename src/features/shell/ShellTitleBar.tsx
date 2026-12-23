import { cleanup, computed, Image, platform, signal, View, windowSize } from 'nsh';
import { currentWindow, titleBar } from 'nsh/desktop';
import logo from '../../../assets/opencard-logo-ui.svg';
import { AppearanceShaderPreview, OcActionBar, OcButton, OcIcon, OcPhaseImage, OcText } from '../../components';
import type { OcActionDefinition, OcActionMenuEntry } from '../../components';
import { t } from '../../foundation';
import { hairline, useOcTheme } from '../../theme';
import { shellText } from './WorkbenchLayout';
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
function menuGroups(shell: ShellController): OcActionDefinition[] {
  const mod = platform.os === 'macos' ? '⌘' : 'Ctrl';
  const project = shell.store.project();
  const tab = shell.current();
  const active = tab && shell.ports.session?.(tab.id);
  const writable = !!tab && tab.mode !== 'diff';
  const contributions = shell.ports.menus?.();
  const item = (key: ShellCommand, title: string, icon: string, disabled = false, shortcut?: string[]): OcActionDefinition =>
    ({ key, title: t(title), icon, disabled, shortcut });
  const divider = (key: string): OcActionMenuEntry => ({ type: 'divider', key });
  const group = (key: string, children: OcActionMenuEntry[]) => ({ key, title: t('app.menu.' + key), children });
  return [
    group('file', [
      item('new', project ? 'app.menu.closeAndNewProject' : 'app.menu.newProject', 'mdiFolderPlusOutline', false, [mod, 'N']),
      item('new-open-card', 'app.menu.newOpenCard', 'mdiFilePlusOutline', !shell.ports.fileAction, [mod, 'Shift', 'N']),
      divider('file-open'),
      item('open-project', 'sidebar.openProject', 'mdiFolderOpenOutline', !shell.bridge.chooseFolder, [mod, 'O']),
      item('open-file', 'app.menu.openFile', 'mdiFileMultipleOutline', !shell.ports.openFile),
      item('templates', 'projectTemplates.catalogLabel', 'mdiViewGridOutline'),
      item('close-project', 'app.menu.closeProjectFolder', 'mdiCompassOutline', !project),
      divider('file-save'),
      item('save', 'app.menu.save', 'mdiContentSaveOutline', !writable, [mod, 'S']),
      item('save-as', 'app.menu.saveAs', 'mdiContentSaveEditOutline', !writable, [mod, 'Shift', 'S']),
      item('save-all', 'app.menu.saveAll', 'mdiContentSaveAllOutline', !tab),
      ...(contributions?.file?.items ?? []),
    ]),
    group('edit', [
      item('undo', 'app.menu.undo', 'mdiUndo', !writable || active?.canUndo === false, [mod, 'Z']),
      item('redo', 'app.menu.redo', 'mdiRedo', !writable || active?.canRedo === false, [mod, 'Shift', 'Z']),
      ...(contributions?.edit?.items ?? []), divider('edit-settings'),
      item('settings', 'settings.title', 'mdiCogOutline', false, [mod, ',']),
    ]),
    group('view', [
      ...(contributions?.view?.items ?? []),
      item('sidebar', shell.sidebarVisible() ? 'app.shell.collapseSidebar' : 'app.shell.expandSidebar', 'mdiArrowCollapseLeft'),
      item('bottom', shell.layout().bottomCollapsed ? 'app.shell.expandBottomPanel' : 'app.shell.collapseBottomPanel', 'mdiChevronUp'),
      item('inspector', shellText('检查器', 'Inspector'), 'mdiDockRight'),
      item('logs', 'app.problems.outputTab', 'mdiConsole'),
      divider('view-display'),
      item('fullscreen', shell.fullscreen() ? 'app.shell.exitFullscreen' : 'app.shell.enterFullscreen', 'mdiFullscreen', false, ['F11']),
    ]),
    group('help', [
      item('updates', 'app.updater.check', 'mdiRefresh'),
      item('tutorial', 'settings.cards.tutorials', 'mdiSchoolOutline'),
      ...(contributions?.help?.items ?? []), divider('help-feedback'),
      item('feedback', 'app.menu.sendFeedback', 'mdiPencilOutline'),
      item('history', 'app.menu.viewFeedback', 'mdiFormatListBulletedSquare'),
      divider('help-about'), item('about', 'app.menu.aboutOpenCard', 'mdiHelpCircleOutline'),
    ]),
  ];
}
function owns(entries: readonly OcActionMenuEntry[], key: string): boolean {
  return entries.some(item => item.key === key || (item.type !== 'divider' && !!item.children
    && owns(typeof item.children === 'function' ? item.children() : item.children, key)));
}
// Keep native hit testing (including Snap Layouts) but draw with the active OpenCard foreground.
function WindowsCaption() {
  const theme = useOcTheme();
  const win = currentWindow();
  const paths = {
    minimize: 'M2 11h20v2H2z',
    maximize: 'M2 2h20v20H2zM4 4v16h16V4z',
    restore: 'M6 2h16v16h-4v4H2V6h4zM8 4v2h10v10h2V4zM4 8v12h12V8z',
    close: 'M2 3.5 3.5 2 12 10.5 20.5 2 22 3.5 13.5 12 22 20.5 20.5 22 12 13.5 3.5 22 2 20.5 10.5 12z',
  };
  return <View style={{ flexDirection: 'row', flexShrink: 0 }}>
    {(['minimize', 'maximize', 'close'] as const).map(control => {
      const action = () => control === 'maximize' && win.state()?.mode === 'maximized' ? 'restore' : control;
      const hover = signal(false);
      const closing = () => hover() && control === 'close';
      return <View desktop={{ windowControl: control }} accessibilityLabel={t('app.shell.' + action())}
        onMouseEnter={() => hover.set(true)} onMouseLeave={() => hover.set(false)}
        style={{ width: 46, height: 40, alignItems: 'center', justifyContent: 'center',
          backgroundColor: closing() ? theme.color('danger') : hover() ? theme.color('bg-hover') : 'transparent' }}>
        <OcIcon path={paths[action()]} size={12} color={closing() ? '#ffffff' : theme.color('fg-default')} />
      </View>;
    })}
  </View>;
}

export function ShellTitleBar(props: FrameProps) {
  const { shell } = props;
  const theme = useOcTheme();
  const tasks = computed(() => shell.bridge.tasks?.() ?? []);
  const taskOpen = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const showTasks = () => { clearTimeout(timer); taskOpen.set(!!tasks().length); };
  const hideTasks = () => { timer = setTimeout(() => taskOpen.set(false), 120); };
  cleanup(() => clearTimeout(timer));
  const choose = (key: string) => {
    const owner = Object.values(shell.ports.menus?.() ?? {}).find(group => group && owns(group.items, key));
    if (owner) return owner.select(key);
    shell.command(key as ShellCommand);
  };
  const project = () => shell.store.project();
  const switcher = () => [{
    key: 'projects',
    title: project().split('/').pop() || t('app.shell.space.welcome'),
    icon: 'mdiFolderOutline',
    children: shell.store.recent().map(p => ({ key: p.path, title: p.name, active: p.path === project() })),
  }];
  const wide = () => windowSize().width >= 960;
  const latest = () => shell.notifications.latest();
  return <View testID="shell-titlebar" style={{
    height: 40, flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'),
    backgroundColor: theme.id() === 'light' ? theme.color('bg-base', 0.86) : 'transparent',
    paddingLeft: titleBar().left + theme.number('space-xs'),
    paddingRight: platform.os === 'windows' ? 0 : titleBar().right + theme.number('space-xs'),
    borderBottomWidth: hairline(), borderColor: theme.color('border-muted'), zIndex: theme.number('z-shell-floating-control'),
  }}>
    {tasks().length > 0 && <AppearanceShaderPreview progress={taskProgress(tasks())}
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, pointerEvents: 'none' }} />}
    <View ref={shell.anchor('shell.titlebar-menus')} style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
      <Image src={logo} accessibilityLabel="OpenCard" style={{ width: 22, height: 22, tintColor: theme.staticColor('fg-default') }} />
      <OcButton testID="toggle-sidebar" ref={shell.anchor('shell.sidebar-toggle')} iconOnly
        icon={shell.sidebarVisible() ? 'mdiArrowCollapseLeft' : 'mdiArrowExpandRight'}
        accessibilityLabel={t(shell.sidebarVisible() ? 'app.shell.collapseSidebar' : 'app.shell.expandSidebar')}
        onPress={() => shell.command('sidebar')} />
      <OcActionBar menubar items={menuGroups(shell)} overflow="none" size="md" onSelect={e => choose(e.key)} />
    </View>
    {wide() && !!project() && <View ref={shell.anchor('shell.page-heading')}
      style={{ flexDirection: 'row', alignItems: 'center', maxWidth: '25%' }}>
      <OcActionBar items={switcher()} appearance="text" overflow="none" onSelect={e => void shell.openProject(e.key)} />
      {shell.current() && <OcText tone="muted" size="sm" truncate style={{ flexShrink: 1 }}>{' / ' + shell.current()!.title}</OcText>}
    </View>}
    <View desktop={{ windowDrag: !shell.fullscreen() }} ref={shell.anchor('shell.titlebar-tasks')}
      onMouseEnter={showTasks} onMouseLeave={hideTasks}
      style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', minWidth: 0 }}>
      {tasks().length
        ? <OcText truncate size="sm">
          {tasks().length === 1 ? tasks()[0]!.title : t('app.shell.activeTasks', { count: tasks().length })}
        </OcText>
        : <OcPhaseImage logo={false} direction="reverse" durationMs={12000} alt="OpenCard" style={{ width: 84, height: 28 }} />}
    </View>
    <View ref={shell.anchor('shell.titlebar-notices')} style={{ flexDirection: 'row', alignItems: 'center', maxWidth: '20%' }}>
      {wide() && latest() && <OcText size="sm" tone="muted" truncate style={{ flexShrink: 1 }}>{latest()?.message}</OcText>}
      <OcButton testID="shell-notices" iconOnly icon="mdiBellOutline" active={shell.noticeOpen()}
        accessibilityLabel={shellText('通知', 'Notifications')} onPress={() => shell.command('notifications')} />
    </View>
    {project() && shell.ports.gitPanel && <OcButton testID="toggle-git" iconOnly icon="mdiSourceBranch"
      active={shell.ports.gitVisible?.()} accessibilityLabel="Git" onPress={() => shell.command('collaboration')} />}
    <OcButton testID="toggle-theme" iconOnly icon={theme.id() === 'dark' ? 'mdiWeatherSunny' : 'mdiWeatherNight'}
      accessibilityLabel={shellText('切换主题', 'Toggle theme')} onPress={() => shell.store.updateSettings({
        ...shell.store.state().settings, theme: theme.id() === 'dark' ? 'light' : 'dark',
      })} />
    {wide() && <OcButton testID="open-settings" iconOnly icon="mdiCogOutline" accessibilityLabel={t('settings.title')}
      onPress={() => shell.command('settings')} />}
    <OcButton iconOnly icon={shell.fullscreen() ? 'mdiFullscreenExit' : 'mdiFullscreen'}
      accessibilityLabel={t(shell.fullscreen() ? 'app.shell.exitFullscreen' : 'app.shell.enterFullscreen')}
      onPress={() => shell.command('fullscreen')} />
    {platform.os === 'windows' && !shell.fullscreen() && <WindowsCaption />}
    {taskOpen() && tasks().length > 0 && <View onMouseEnter={showTasks} onMouseLeave={hideTasks}
      style={{ position: 'absolute', top: 40, alignSelf: 'center', left: '35%', padding: theme.number('space-sm'),
        borderRadius: theme.number('radius-surface'), backgroundColor: theme.color('bg-raised'), boxShadow: theme.token('shadow-lg') }}>
      {tasks().map(task => <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs') }}>
        <OcText>{task.title + ' · ' + Math.round(100 * taskProgress([task])) + '%'}</OcText>
        {task.cancel && <OcButton icon="mdiClose" iconOnly accessibilityLabel={t('app.shell.cancelTask')} onPress={task.cancel} />}
      </View>)}
    </View>}
  </View>;
}
