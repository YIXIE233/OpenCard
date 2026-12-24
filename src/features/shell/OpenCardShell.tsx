import { cleanup, colorScheme, computed, effect, keymap, locale, platform, reduceMotion, setColorScheme, signal, untracked } from 'nsh';
import { View, windowSize } from 'nsh';
import { currentWindow, Window } from 'nsh/desktop';
import type { WindowPlacement } from 'nsh/desktop';
import { OcButton, OcOverlayGroupHost, OcText, OcTooltipHost, useTreeDragHints } from '../../components';
import { setLocale, t } from '../../foundation';
import { resolveMotionDuration } from '../../foundation/theme';
import { ThemeProvider, useOcTheme } from '../../theme';
import { createAppStateStore, nativeStatePersistence, windowSizes } from '../app-state';
import { NotificationStack } from '../notifications';
import { sessionBlocksInteraction, TutorialHost } from '../tutorials';
import { createShellController } from './controller';
import type { ShellController } from './controller';
import type { ShellCommand, ShellControllerOptions } from './ports';
import { ProjectRoute, SettingsRoute, ShellDialogs } from './ShellDialogs';
import { ShellTitleBar } from './ShellTitleBar';
import { WelcomeView } from './WelcomeView';
import { WorkbenchLayout } from './WorkbenchLayout';
import type { FrameProps } from './WorkbenchLayout';
import { BottomPanel, WorkbenchShell } from './WorkbenchShell';
import { filterSupportedExternalOpenPaths } from '../workspace';
import { OPEN_CARD_VERSION } from '../settings/releaseNotes';

export interface OpenCardShellProps extends ShellControllerOptions {
  restoreWindow?: boolean;
  controller?: ShellController;
  autoTutorial?: boolean;
  startupNotes?: boolean;
  reduceMotion?: boolean;
}
function bindShortcuts(shell: ShellController) {
  function invoke(action: ShellCommand) {
    if (shell.dialog() || shell.review() || sessionBlocksInteraction(shell.tutorials.session())) return;
    shell.command(action);
  }
  const commands: Record<string, ShellCommand> = {
    'mod+n': 'new', 'mod+shift+n': 'new-open-card',
  };
  const editors: Record<string, ShellCommand> = {
    'mod+s': 'save', 'mod+z': 'undo', 'mod+shift+z': 'redo', 'mod+y': 'redo',
  };
  // The Windows/GTK hosts reserve F11; keymap.bind throws for it on those hosts.
  if (platform.os === 'macos') cleanup(keymap.bind('f11', () => invoke('fullscreen'), { repeat: false }));
  const editingPage = () => shell.route() === 'workbench' || shell.route() === 'collaboration';
  const modifiers = platform.os === 'macos' ? ['mod', 'ctrl'] : ['mod'];
  for (const mod of modifiers) {
    for (const [key, action] of Object.entries(commands)) {
      cleanup(keymap.bind(key.replace('mod', mod), () => invoke(action), { repeat: false }));
    }
    for (const [key, action] of Object.entries(editors)) {
      const history = action === 'undo' || action === 'redo';
      cleanup(keymap.bind(key.replace('mod', mod), () => {
        if (editingPage() && shell.current()) invoke(action);
      }, { when: history ? 'notEditing' : 'always', repeat: history }));
    }
  }
  effect(() => {
    const tab = shell.current();
    if (!tab || !editingPage() || shell.dialog() || shell.review() || shell.releaseNotesOpen()) return;
    const unbind = modifiers.map(mod => keymap.bind(mod + '+w', () => invoke('close-tab'), { repeat: false }));
    return () => unbind.forEach(dispose => dispose());
  });
  cleanup(keymap.bind('escape', () => {
    if (shell.releaseNotesOpen()) { shell.closeReleaseNotes(); return; }
    if (shell.dialog() || shell.review()) return;
    if (shell.noticeOpen() || shell.taskOpen()) {
      shell.noticeOpen.set(false);
      shell.taskOpen.set(false);
    }
    else if (shell.tutorials.session()) shell.tutorials.exit();
    else if (['settings', 'about', 'create-project'].includes(shell.route())) shell.closePage();
  }, { passThrough: true }));
}

function ShellFrame(props: FrameProps) {
  const { shell } = props;
  const Export = shell.ports.exportPage;
  const LegacyExport = shell.ports.exportDialog;
  const theme = useOcTheme();
  const dropping = signal(false);
  const { notifications, tutorials, store } = shell;
  bindShortcuts(shell);
  const modal = computed(() => !!shell.dialog() || !!shell.review() || shell.releaseNotesOpen());
  return <View testID="opencard-shell" onLayout={({ bounds }) => {
    const narrow = bounds.size.width < 960;
    shell.narrow.set(narrow);
    if (!narrow) shell.expandedOnNarrow.set(false);
  }} onFileDragEnter={event => {
    queueMicrotask(() => dropping.set(filterSupportedExternalOpenPaths(event.uris).length > 0 && !shell.externalDropOverTree()));
  }} onFileDragLeave={() => dropping.set(false)} onFileDrop={event => {
      dropping.set(false);
      const overTree = shell.externalDropOverTree();
      shell.externalDropOverTree.set(false);
      if (!overTree) void shell.external(filterSupportedExternalOpenPaths(event.uris));
    }}
    macos={platform.os === 'macos' && theme.backdrop() ? {
      backdrop: { material: 'underWindowBackground', blending: 'behindWindow', state: 'followsWindowActiveState' },
    } : undefined}
    style={{ flex: 1, backgroundColor: theme.veil() }}>
    <ShellTitleBar shell={shell} />
    {shell.route() === 'welcome' ? <WelcomeView shell={shell} />
      : shell.route() === 'settings' ? <SettingsRoute shell={shell} page="general" />
        : shell.route() === 'about' ? <SettingsRoute shell={shell} page="about" />
          : shell.route() === 'create-project' ? <ProjectRoute shell={shell} />
          : shell.route() === 'market' || shell.route() === 'test' ? <WorkbenchLayout shell={shell} sidebar={null}>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <OcText tone="muted">{t('app.shell.space.comingSoon')}</OcText>
          </View></WorkbenchLayout> : shell.route() === 'export' && Export ? <WorkbenchLayout shell={shell} sidebar={null}>
            <View testID="export-page" style={{ flex: 1, minWidth: 0, minHeight: 0 }}><Export /></View></WorkbenchLayout>
            : <WorkbenchShell shell={shell} />}
    {shell.bottomVisible() && <BottomPanel shell={shell} />}
    {!shell.bottomVisible() && <View
      style={{ position: 'absolute', right: theme.number('space-sm'), bottom: theme.number('space-sm'),
        zIndex: theme.number('z-shell-floating-control') }}>
      <OcButton testID="toggle-bottom" iconOnly icon="mdiChevronUp" size="sm" variant="outline"
        accessibilityLabel={t('app.shell.expandBottomPanel')} onPress={() => shell.command('bottom')} />
    </View>}
    {!modal() && <>
      <OcOverlayGroupHost group="menu" />
      <OcOverlayGroupHost group="titlebar-notices" />
      <OcOverlayGroupHost group="titlebar-tasks" />
    </>}
    {notifications.active().length > 0 && <View style={{ position: 'absolute', right: 16, bottom: 40,
      zIndex: theme.number('z-popover'), maxWidth: '70%' }}>
      <NotificationStack store={notifications} />
    </View>}
    {dropping() && !shell.externalDropOverTree() && <View testID="shell-file-drop"
      style={{ position: 'absolute', top: 40, right: 0, bottom: 0, left: 0,
      zIndex: theme.number('z-file-drop'), pointerEvents: 'none', alignItems: 'center', justifyContent: 'center',
      backgroundColor: theme.color('bg-base', 0.75), borderWidth: 2, borderColor: theme.color('border-accent') }}>
      <OcText bold size="lg">{t('app.shell.dropFilesToOpen')}</OcText>
    </View>}
    <ShellDialogs shell={shell} />
    {LegacyExport && !Export && <LegacyExport />}
    {store.isReady() && <TutorialHost store={tutorials} targetRefs={shell.targets} viewportSize={windowSize()} />}
    <OcTooltipHost />
  </View>;
}

export const shellTitleBar = { style: 'hidden', height: 40, controls: platform.os === 'macos' ? 'system' : 'app' } as const;

export function OpenCardShell(props: OpenCardShellProps = {}) {
  const shell = props.controller ?? createShellController({
    bridge: props.bridge,
    store: props.store ?? createAppStateStore(props.bridge?.persistence ?? nativeStatePersistence()),
  });
  const { store, bridge, tutorials, notifications, tips } = shell;
  const win = currentWindow();
  const settings = computed(() => store.state().settings);
  // Observe after mounting the editor: native sessions are created lazily by the registry.
  effect(() => {
    const id = store.workspace().previewId;
    if (id && shell.ports.session?.(id)?.dirty) untracked(() => shell.keepPreview(id));
  });
  let disposed = false;
  // NSH draws the system caption and the native editor palette outside ThemeProvider.
  const material = () => settings().backdrop && shell.materialAvailable();
  const appearance = computed(() => platform.os === 'macos' && !material() ? 'system' : settings().theme);
  let previousMode: string | undefined;
  let captionTimer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    if (!store.isReady()) return;
    const mode = appearance();
    const delay = props.reduceMotion || reduceMotion() ? 0 : resolveMotionDuration(1200, settings().speed) / 2;
    if (previousMode === mode) return;
    if (captionTimer) clearTimeout(captionTimer);
    captionTimer = setTimeout(() => { if (!disposed) setColorScheme(mode); }, previousMode ? delay : 0);
    previousMode = mode;
  });
  cleanup(() => { if (captionTimer) clearTimeout(captionTimer); });
  const started = signal(false);
  const resolvedTheme = () => {
    const theme = settings().theme;
    return theme === 'system' ? colorScheme() : theme;
  };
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
    const min = windowSizes().minimum;
    if (width >= min.width && height >= min.height) store.updateWindow({ width, height, maximized: place.mode === 'maximized' });
  }
  cleanup(win.on('closePress', () => {
    rememberSize();
    void shell.requestClose(() => win.close());
  }));
  let placement: WindowPlacement | undefined;
  let transitionTimer: ReturnType<typeof setTimeout> | undefined;
  const syncMode = (full: boolean) => {
    clearTimeout(transitionTimer);
    shell.fullscreenPending.set(false);
    shell.fullscreen.set(full);
  };
  cleanup(() => clearTimeout(transitionTimer));
  cleanup(win.on('modeChange', e => {
    const full = e.mode === 'fullScreen';
    if (!shell.fullscreenPending() || full === shell.fullscreen()) syncMode(full);
  }));
  effect(() => {
    const enabled = shell.fullscreen();
    const native = untracked(() => win.state());
    if (!native || (native.mode === 'fullScreen') === enabled) return;
    queueMicrotask(() => {
      if (disposed || shell.fullscreenPending() || shell.fullscreen() !== enabled) return;
      shell.fullscreenPending.set(true);
      // setMode is fire-and-forget. Unlock on modeChange, not when the call returns.
      transitionTimer = setTimeout(() => syncMode(win.state()?.mode === 'fullScreen'), 2000);
      try {
        if (enabled) {
          placement = native.placement;
          win.setMode('fullScreen');
        } else if (placement) {
          win.setPlacement(placement);
          placement = undefined;
        } else win.setMode('normal');
      } catch (reason) { syncMode(!enabled); shell.fail(reason); }
    });
  });
  effect(() => {
    const enabled = material();
    win.set({ titleBar: shellTitleBar, closeOnPress: false,
      backdrop: platform.os === 'macos' ? 'none' : enabled ? 'sidebar' : 'none',
      transparent: platform.os === 'macos' && enabled });
  });
  effect(() => {
    const language = settings().language;
    const selected = language === 'system' ? (locale().startsWith('zh') ? 'zh-CN' : 'en-US') : language;
    queueMicrotask(() => { if (!disposed) setLocale(selected); });
  });
  effect(() => {
    if (!store.isReady()) return;
    const value = settings();
    queueMicrotask(() => {
      if (disposed) return;
      notifications.setHistoryLimit(value.titleBarNoticeHistoryLimit);
      tips.configure(value.tipsEnabled, value.tipsIntervalMinutes);
      if (bridge.settingsChanged) void shell.run(() => bridge.settingsChanged?.(value));
    });
  });
  effect(() => {
    if (!started() || props.autoTutorial === false || shell.busy() || shell.review() || tutorials.session()) return;
    if (shell.dialog() || shell.releaseNotesOpen()) return;
    const page = shell.route();
    const id = page === 'create-project' && bridge.templates ? 'welcome'
      : page === 'welcome' ? 'overview'
      : page === 'export' && shell.ports.hasActiveExportProfile?.() ? 'exportProject'
      : page === 'collaboration' ? (shell.ports.needsGitInitialization?.() ?? !shell.ports.branch?.())
        ? 'initializeVersionControl' : 'versionControl'
      : page === 'workbench' && store.project() ? 'workbench' : null;
    if (id && !store.state().seenTutorials.includes(id)) {
      queueMicrotask(() => { if (!disposed && shell.route() === page && !tutorials.session()) tutorials.start(id); });
    }
  });
  void store.initialize().then(async () => {
    if (disposed) return;
    if (store.error()) shell.fail(store.error());
    if (win.state() && (props.restoreWindow ?? (!props.controller && !props.store))) {
      const { width, height, maximized } = store.state().windowState;
      const min = windowSizes().minimum;
      win.setBounds({ size: { width: Math.max(min.width, width), height: Math.max(min.height, height) } });
      if (maximized) win.setMode('maximized');
    }
    restoring = false;
    await queued;
    const last = store.state().projects.lastProject;
    if (!disposed && last && settings().reopenLastProject && bridge.openProject && !store.project() && !shell.allTabs().length) {
      await shell.openProject(last);
    }
    if (disposed) return;
    if (props.startupNotes !== false && settings().showReleaseNotesAfterUpdate
      && settings().seenReleaseNotesVersion !== OPEN_CARD_VERSION) {
      shell.releaseNotesOpen.set(true);
    }
    started.set(true);
  });
  cleanup(() => {
    disposed = true;
    unsubscribe?.();
    shell.dispose();
    void store.flush().catch(bridge.reportError ?? (() => {}));
  });
  const palette = () => settings().themes[resolvedTheme()];
  const softwareRenderer = platform.os === 'linux' && bridge.linuxRenderer?.().toLowerCase() === 'cairo';
  return <ThemeProvider theme={resolvedTheme()} softwareRenderer={softwareRenderer}
    overrides={palette().colors} accentNeighborAngle={palette().accentNeighborAngle}
    typography={{ baseFontSize: settings().baseFontSize, fontFamily: palette().fontFamily }}
    speed={settings().speed} reduceMotion={props.reduceMotion} glassIntensity={settings().glassIntensity}
    phaseImageSpeed={settings().phaseImageSpeed} backdrop={material()}>
    <useTreeDragHints.Provider value={() => settings().dragHints}>
      <ShellFrame shell={shell} />
    </useTreeDragHints.Provider>
  </ThemeProvider>;
}

export function OpenCardWindow(props: OpenCardShellProps = {}) {
  const { initial: defaultSize, minimum: minSize } = windowSizes();
  return <Window id="main" title="OpenCard" titleBar={shellTitleBar}
    closeOnPress={false} backdrop="none" defaultSize={defaultSize} minSize={minSize}>
    {() => <OpenCardShell {...props} />}
  </Window>;
}
