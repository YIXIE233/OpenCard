import { cleanup, colorScheme, computed, effect, keymap, locale, platform, setColorScheme, signal, untracked, View, windowSize } from 'nsh';
import { currentWindow, Window } from 'nsh/desktop';
import { OcButton, OcOverlayGroupHost, OcText, OcTooltipHost } from '../../components';
import { setLocale, t } from '../../foundation';
import { ThemeProvider, useOcTheme } from '../../theme';
import { createAppStateStore, nativeStatePersistence } from '../app-state';
import { NotificationHistory, NotificationStack } from '../notifications';
import { sessionBlocksInteraction, TutorialHost } from '../tutorials';
import { createShellController } from './controller';
import type { ShellController } from './controller';
import type { ShellCommand, ShellControllerOptions } from './ports';
import { ShellDialogs } from './ShellDialogs';
import { ShellTitleBar } from './ShellTitleBar';
import { WelcomeView } from './WelcomeView';
import type { FrameProps } from './WorkbenchLayout';
import { BottomPanel, WorkbenchShell } from './WorkbenchShell';

export interface OpenCardShellProps extends ShellControllerOptions {
  restoreWindow?: boolean;
  controller?: ShellController;
  autoTutorial?: boolean;
  reduceMotion?: boolean;
}
function bindShortcuts(shell: ShellController) {
  function invoke(action: ShellCommand) {
    if (shell.dialog() || shell.review() || sessionBlocksInteraction(shell.tutorials.session())) return;
    shell.command(action);
  }
  const commands: Record<string, ShellCommand> = {
    // F11 is reserved by NSH: modeChange syncs its built-in fullscreen action.
    'mod+n': 'new', 'mod+shift+n': 'new-open-card', 'mod+o': 'open-project',
    'mod+,': 'settings', 'mod+b': 'sidebar', 'mod+j': 'bottom',
  };
  const editors: Record<string, ShellCommand> = {
    'mod+s': 'save', 'mod+shift+s': 'save-as', 'mod+w': 'close-tab', 'mod+\\': 'split',
    'mod+z': 'undo', 'mod+shift+z': 'redo', 'mod+y': 'redo',
  };
  for (const [key, action] of Object.entries(commands)) {
    cleanup(keymap.bind(key, () => invoke(action), { repeat: false }));
  }
  for (const [key, action] of Object.entries(editors)) {
    if (platform.os === 'macos' && key === 'mod+y') continue;
    const history = action === 'undo' || action === 'redo';
    cleanup(keymap.bind(key, () => {
      if (shell.route() === 'workbench' && shell.current()) invoke(action);
    }, { when: history ? 'notEditing' : 'always', repeat: history }));
  }
  cleanup(keymap.bind('escape', () => {
    if (shell.dialog() || shell.review()) return;
    if (shell.noticeOpen()) shell.noticeOpen.set(false);
    else if (shell.tutorials.session()) shell.tutorials.exit();
  }, { passThrough: true }));
}

function ShellFrame(props: FrameProps) {
  const { shell } = props;
  const Export = shell.ports.exportDialog;
  const theme = useOcTheme();
  const dropping = signal(false);
  const { notifications, tutorials, store } = shell;
  bindShortcuts(shell);
  const modal = computed(() => !!shell.dialog() || !!shell.review());
  return <View testID="opencard-shell" onLayout={({ bounds }) => {
    const narrow = bounds.size.width < 960;
    shell.narrow.set(narrow);
    if (!narrow) shell.expandedOnNarrow.set(false);
  }} onFileDragEnter={event => dropping.set(event.uris.length > 0)}
    onFileDragLeave={() => dropping.set(false)} onFileDrop={event => {
      dropping.set(false);
      void shell.external(event.uris);
    }}
    macos={theme.backdrop() ? {
      backdrop: { material: 'underWindowBackground', blending: 'behindWindow', state: 'followsWindowActiveState' },
    } : undefined}
    style={{ flex: 1, backgroundColor: theme.veil() }}>
    <ShellTitleBar shell={shell} />
    {shell.route() === 'welcome' ? <WelcomeView shell={shell} /> : <WorkbenchShell shell={shell} />}
    {shell.route() === 'welcome' && shell.bottomVisible() && <BottomPanel shell={shell} />}
    {!modal() && <>
      <OcOverlayGroupHost group="menu" />
      <OcOverlayGroupHost group="titlebar-notices" />
      <OcOverlayGroupHost group="titlebar-tasks" />
    </>}
    {notifications.active().length > 0 && <View style={{ position: 'absolute', right: 16, bottom: 40,
      zIndex: theme.number('z-popover'), maxWidth: '70%' }}>
      <NotificationStack store={notifications} />
    </View>}
    {shell.noticeOpen() && <View testID="shell-history" style={{ position: 'absolute', top: 40, right: 12,
      backgroundColor: theme.color('bg-raised'), padding: theme.number('space-xs'), zIndex: theme.number('z-popover'),
      borderRadius: theme.number('radius-surface'), boxShadow: theme.token('shadow-lg') }}>
      <NotificationHistory store={notifications} />
      <OcButton label={t('app.shell.close')} onPress={() => shell.noticeOpen.set(false)} />
    </View>}
    {dropping() && <View testID="shell-file-drop" style={{ position: 'absolute', top: 40, right: 0, bottom: 0, left: 0,
      zIndex: theme.number('z-file-drop'), pointerEvents: 'none', alignItems: 'center', justifyContent: 'center',
      backgroundColor: theme.color('bg-base', 0.75), borderWidth: 2, borderColor: theme.color('border-accent') }}>
      <OcText bold size="lg">{t('app.shell.dropFilesToOpen')}</OcText>
    </View>}
    <ShellDialogs shell={shell} />
    {Export && <Export />}
    {store.isReady() && <TutorialHost store={tutorials} targetRefs={shell.targets} viewportSize={windowSize()} />}
    <OcTooltipHost />
  </View>;
}

export const shellTitleBar = { style: 'hidden', height: 40, controls: platform.os === 'windows' ? 'app' : 'system' } as const;

export function OpenCardShell(props: OpenCardShellProps = {}) {
  const shell = props.controller ?? createShellController({
    bridge: props.bridge,
    store: props.store ?? createAppStateStore(props.bridge?.persistence ?? nativeStatePersistence()),
  });
  const { store, bridge, tutorials, notifications, tips } = shell;
  const win = currentWindow();
  const settings = computed(() => store.state().settings);
  let disposed = false;
  // NSH draws the system caption and the native editor palette outside ThemeProvider.
  const appearance = computed(() => settings().theme);
  effect(() => {
    const mode = appearance();
    queueMicrotask(() => { if (!disposed) setColorScheme(mode); });
  });
  const started = signal(false);
  const resolvedTheme = () => {
    const theme = settings().theme;
    return theme === 'system' ? colorScheme() : theme;
  };
  const material = () => settings().backdrop && shell.materialAvailable();
  let restoring = true;
  let queued = Promise.resolve();
  const unsubscribe = bridge.subscribeOpen?.(uris => {
    queued = queued.then(async () => {
      await store.initialize();
      if (!disposed) await shell.external(uris);
    });
  });
  function rememberSize() {
    if (restoring || disposed) return;
    const place = win.state()?.placement;
    if (!place || place.mode === 'fullScreen') return;
    const { width, height } = place.bounds.size;
    if (width >= 640 && height >= 420) store.updateWindow({ width, height, maximized: place.mode === 'maximized' });
  }
  cleanup(win.on('closePress', () => {
    rememberSize();
    void shell.requestClose(() => win.close());
  }));
  cleanup(win.on('modeChange', e => shell.fullscreen.set(e.mode === 'fullScreen')));
  effect(() => {
    const enabled = shell.fullscreen();
    const native = untracked(() => win.state());
    if (native && (native.mode === 'fullScreen') !== enabled) {
      win.setMode(enabled ? 'fullScreen' : store.state().windowState.maximized ? 'maximized' : 'normal');
    }
  });
  effect(() => {
    const enabled = material();
    win.set({ titleBar: shellTitleBar, closeOnPress: false,
      backdrop: enabled ? 'sidebar' : 'none' });
  });
  effect(() => {
    const language = settings().language;
    const selected = language === 'system' ? (locale().startsWith('zh') ? 'zh-CN' : 'en-US') : language;
    untracked(() => setLocale(selected));
  });
  effect(() => {
    if (!store.isReady()) return;
    const value = settings();
    untracked(() => {
      notifications.setHistoryLimit(value.titleBarNoticeHistoryLimit);
      tips.configure(value.tipsEnabled, value.tipsIntervalMinutes);
      if (bridge.settingsChanged) void shell.run(() => bridge.settingsChanged?.(value));
    });
  });
  effect(() => {
    if (!started() || props.autoTutorial === false || shell.busy() || shell.review() || tutorials.session()) return;
    const dialog = shell.dialog();
    const id = dialog === 'new' || dialog === 'templates' ? (bridge.templates ? 'welcome' : null)
      : dialog ? null : shell.route() === 'welcome' ? 'overview' : store.project() ? 'workbench' : null;
    if (id && !store.state().seenTutorials.includes(id)) untracked(() => tutorials.start(id));
  });
  void store.initialize().then(async () => {
    if (disposed) return;
    if (store.error()) shell.fail(store.error());
    if (win.state() && (props.restoreWindow ?? (!props.controller && !props.store))) {
      const { width, height, maximized } = store.state().windowState;
      win.setBounds({ size: { width, height } });
      if (maximized) win.setMode('maximized');
    }
    restoring = false;
    await queued;
    const last = store.state().projects.lastProject;
    if (!disposed && last && settings().reopenLastProject && bridge.openProject && !store.project() && !shell.allTabs().length) {
      await shell.openProject(last);
    }
    if (!disposed) started.set(true);
  });
  cleanup(() => {
    disposed = true;
    unsubscribe?.();
    shell.dispose();
    void store.flush().catch(bridge.reportError ?? (() => {}));
  });
  return <ThemeProvider theme={resolvedTheme()}
    overrides={settings().overrides} accentNeighborAngle={settings().accentNeighborAngle}
    typography={{ baseFontSize: settings().baseFontSize, fontFamily: settings().fontFamily }}
    speed={settings().speed} reduceMotion={props.reduceMotion} glassIntensity={settings().glassIntensity} backdrop={material()}>
    <ShellFrame shell={shell} />
  </ThemeProvider>;
}

export function OpenCardWindow(props: OpenCardShellProps = {}) {
  return <Window id="main" title="OpenCard" titleBar={shellTitleBar}
    closeOnPress={false} defaultSize={{ width: 960, height: 640 }} minSize={{ width: 640, height: 420 }}>
    {() => <OpenCardShell {...props} />}
  </Window>;
}
