import { computed, platform, signal } from 'nsh';
import type { ViewRef } from 'nsh';
import { createNotificationStore } from '../notifications';
import { createTutorialStore } from '../tutorials';
import { createTipStore } from '../tips';
import { getAppErrorMeaning, isAppErrorCode, publishAppOutput, reportAppError } from '../logging';
import { getLocale } from '../../foundation/i18n';
import { t } from '../../foundation';
import { changeTabs, closePreview, createAppStateStore, detachedCard, projectIdentity } from '../app-state';
import type { EditorTab } from '../app-state';
import { isSameOrDescendantIdentity, pathIdentity, resolveWorkspacePath } from '../workspace/workspacePaths';
import { projectTrashRoots } from '../workspace/workspaceController';
import type { WorkspaceMoveEntry } from '../workspace/workspaceController';
import { OPEN_CARD_VERSION } from '../settings/releaseNotes';
import type {
  EditorCommand, ProjectSummary, Result, ShellCommand, ShellControllerOptions, ShellDialog, WorkspaceFileAction,
} from './ports';

type Review = { tabs: EditorTab[]; decide: (choices?: ReadonlyMap<string, 'save' | 'discard'>) => void };
type ShellRoute = 'welcome' | 'workbench' | 'settings' | 'about' | 'market' | 'test' | 'collaboration' | 'export' | 'create-project';
export function createShellController(options: ShellControllerOptions = {}) {
  const bridge = options.bridge ?? {};
  // NSH reports Windows 10 and 11 as 10.0; native host capability takes precedence.
  const materialAvailable = () => bridge.materialAvailable?.() ?? (platform.os === 'windows' || platform.os === 'macos');
  const store = options.store ?? createAppStateStore(bridge.persistence);
  const ports = bridge.workspace ?? {};
  const route = signal<ShellRoute>(store.project() ? 'workbench' : 'welcome');
  const dialog = signal<ShellDialog | null>(null);
  const review = signal<Review | null>(null);
  const busy = signal(false);
  const error = signal('');
  const noticeOpen = signal(false);
  const taskOpen = signal(false);
  const releaseNotesOpen = signal(false);
  const externalDropOverTree = signal(false);
  const sidebarFilters = {
    projectFiles: signal<string | null>(null),
    openedEditors: signal<string | null>(null),
  };
  const returnRoute = signal<ShellRoute>(route());
  const fullscreenPending = signal(false);
  const notifications = createNotificationStore({
    meaningForCode: (code, locale) => isAppErrorCode(code) ? getAppErrorMeaning(code, locale) : code,
    reportError(code, details) {
      if (isAppErrorCode(code)) reportAppError(code, details, { locale: getLocale() });
    },
  });
  const tutorials = createTutorialStore({ onSeen: store.markTutorialSeen });
  const tips = createTipStore();
  const targets: Record<string, ViewRef | undefined> = {};
  const anchor = (key: string) => (node: ViewRef | null) => { targets[key] = node ?? undefined; };
  const highlights = (key: string) => tutorials.session()?.step.targets.some(target => target.key === key);
  const narrow = signal(false);
  const expandedOnNarrow = signal(false);
  const sidebarVisible = () => (!layout().sidebarCollapsed && (!narrow() || expandedOnNarrow())) || !!highlights('shell.sidebar')
    || !!tutorials.session()?.step.targets.some(target => target.key.startsWith('workbench.'));
  const previewBottom = signal(false);
  const bottomVisible = () => previewBottom() || !layout().bottomCollapsed || !!highlights('shell.bottom-panel');
  let collapseTimer: ReturnType<typeof setTimeout> | undefined;
  const expandBottom = () => {
    clearTimeout(collapseTimer);
    if (layout().bottomCollapsed) previewBottom.set(true);
  };
  const leaveBottom = () => {
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(() => { if (!layout().bottomPinned) previewBottom.set(false); }, 180);
  };
  const dispose = () => {
    clearTimeout(collapseTimer);
    ++projectEpoch;
    ++generation;
    ++selection;
    review()?.decide();
    tutorials.exit();
    tips.stop();
    notifications.clear();
  };
  const fullscreen = signal(false);
  const layout = () => store.state().layout;
  const current = store.activeTab;
  const allTabs = computed(() => {
    const tabs = new Map<string, EditorTab>();
    for (const pane of store.workspace().panes) for (const tab of pane.tabs) tabs.set(tab.id, tab);
    return [...tabs.values()];
  });
  const snapshots = signal(new Map<string, { available: boolean; cover?: string; name?: string }>());
  let generation = 0;
  let projectEpoch = 0;
  async function refreshRecent() {
    if (!bridge.recentSnapshot) return;
    const epoch = ++generation;
    const snapshot = bridge.recentSnapshot;
    const items = await Promise.all(store.recent().map(async ({ path }) => {
      try { return [path, await snapshot(path)] as const; }
      catch { return [path, { available: false }] as const; }
    }));
    if (epoch === generation) snapshots.set(new Map(items));
  }
  function fail(reason: unknown) {
    const message = reason instanceof Error ? reason.message : String(reason);
    error.set(message);
    notifications.notifyError(message);
    publishAppOutput({ severity: 'error', message });
    bridge.reportError?.(message);
  }
  async function run(job: () => Result<unknown>) {
    try { await job(); } catch (reason) { fail(reason); }
  }
  let running: Promise<void> | undefined;
  async function exclusive(job: () => Result<unknown>, enqueue = false) {
    if (busy() && !enqueue) return;
    while (running) await running;
    busy.set(true);
    running = run(job);
    try { await running; } finally { running = undefined; busy.set(false); }
  }
  function keepPreview(id: string) {
    if (store.workspace().previewId === id) store.updateWorkspace(ws => ({ ...ws, previewId: undefined }));
  }
  async function editor(action: EditorCommand, tab = current()) {
    if (!tab) return false;
    const session = ports.session?.(tab.id);
    if (session?.dirty) keepPreview(tab.id);
    if ((action === 'undo' || action === 'redo') && tab.mode === 'diff') return false;
    if (action === 'undo' && session?.canUndo === false) return false;
    if (action === 'redo' && session?.canRedo === false) return false;
    if (ports.saveCardAs && tab.mode !== 'diff' && tab.editorId === 'card-designer' &&
      (!tab.path && action === 'save' || action === 'save-as' && (!tab.path || /\.ocdocument$/i.test(tab.path)))) {
      const saved = await ports.saveCardAs(tab, action === 'save-as');
      if (!saved) return false;
      store.updateWorkspace(ws => ({
        ...ws, previewId: ws.previewId === tab.id ? undefined : ws.previewId,
        panes: ws.panes.map(p => ({
          active: p.active === tab.id ? saved.id : p.active,
          tabs: p.tabs.map(t => t.id === tab.id ? { ...t, ...saved, pinned: t.pinned } : t),
        })),
      }));
      return true;
    }
    return await ports.editorCommand?.(action, tab, session?.rev) ?? false;
  }
  async function approve(tabs: readonly EditorTab[], intent: 'close' | 'trash' = 'close') {
    const epoch = projectEpoch;
    const dirty = tabs.filter(tab => !tab.path && detachedCard(tab) || ports.session?.(tab.id)?.dirty);
    if (!dirty.length) return true;
    const choices = await new Promise<ReadonlyMap<string, 'save' | 'discard'> | undefined>(resolve => {
      review.set({ tabs: dirty, decide: value => { review.set(null); resolve(value); } });
    });
    if (!choices || dirty.some(tab => !choices.has(tab.id))) return false;
    // Saving can be cancelled. Do not discard the remaining sessions before all saves succeed.
    const ordered = [...dirty].sort((a, b) => Number(choices.get(a.id) === 'discard') - Number(choices.get(b.id) === 'discard'));
    for (const tab of ordered) {
      if (epoch !== projectEpoch) return false;
      const choice = choices.get(tab.id)!;
      // Trash may fail. Its discard decision takes effect only when that path has been trashed.
      if (intent === 'trash' && choice === 'discard') continue;
      if (!await editor(choice, tab)) {
        fail(t('app.unsavedEditors.errors.' + (choice === 'save' ? 'saveFailed' : 'closeFailed')));
        return false;
      }
    }
    return epoch === projectEpoch;
  }
  function closeTab(id: string, pane: number, others = false) {
    return exclusive(async () => {
      const ws = store.workspace();
      const group = ws.panes[pane];
      if (!group?.tabs.some(tab => tab.id === id)) return;
      const removing = group.tabs.filter(tab => others ? tab.id !== id && !tab.pinned : tab.id === id);
      const released = removing.filter(tab => !ws.panes[1 - pane]?.tabs.some(other => other.id === tab.id));
      if (!await approve(released)) return;
      if (released.length) await ports.release?.(released.map(tab => tab.id));
      store.tabs({ kind: others ? 'closeOthers' : 'close', id }, pane);
    });
  }
  function acceptProject(project: ProjectSummary) {
    ++projectEpoch;
    const { path, ...details } = project;
    if (tutorials.session()?.tutorialId === 'workbench') tutorials.exit();
    store.openProject(path, details);
    route.set('workbench');
    dialog.set(null);
  }
  async function activate(project: ProjectSummary, relocate?: string) {
    const selected = project.path;
    if (projectIdentity(selected) === projectIdentity(store.project())) {
      route.set('workbench');
      return true;
    }
    if (bridge.canOpenProject && !await bridge.canOpenProject(selected)) return false;
    if (!await approve(allTabs().filter(tab => !detachedCard(tab)))) return false;
    if (bridge.prepareProject && !await bridge.prepareProject(selected)) return false;
    if (store.project()) {
      await bridge.closeProject?.();
      ++projectEpoch;
      store.closeProject();
    }
    const result = bridge.openProject ? await bridge.openProject(selected) : project;
    if (!result) return false;
    if (relocate && projectIdentity(relocate) !== projectIdentity(result.path)) store.forgetRecentProject(relocate);
    acceptProject({ ...project, ...result });
    return true;
  }
  async function openProject(path?: string, relocate?: string): Promise<boolean> {
    let activated = false;
    await exclusive(async () => {
      const selected = path ?? await bridge.chooseFolder?.(relocate);
      if (selected) activated = await activate({ path: selected }, relocate);
    });
    return activated;
  }
  function closeProject(destination: 'current' | 'create-project' = 'current') {
    return exclusive(async () => {
      if (!await approve(allTabs().filter(tab => !detachedCard(tab)))) return;
      await bridge.closeProject?.();
      ++projectEpoch;
      store.closeProject();
      store.updateProjects({ lastProject: '' });
      if (destination === 'create-project') {
        route.set(destination);
        tutorials.completeStep('overview', 'new-project');
      } else route.set(current() ? 'workbench' : 'welcome');
    });
  }
  function resetProjectWorkspace() {
    return exclusive(async () => {
      const root = store.project();
      if (!root || review() || !bridge.settings?.onResetProjectWorkspace) return;
      // The original reset only invalidates the directory index. Never reopen the
      // project or review/release editors: even a failed root read leaves it collapsed.
      await run(() => bridge.settings?.onResetProjectWorkspace?.());
      if (store.project() !== root) return;
      store.updateWorkspace(ws => ({ ...ws, expandedDirectories: [] }), root);
      // Store writes are ordered, so the reset supersedes queued expansion saves.
      await store.flush();
    });
  }
  function existingFile(path: string) {
    if (!path) return;
    const project = store.project();
    const target = pathIdentity(resolveWorkspacePath(project, path));
    return allTabs().find(t => t.mode !== 'diff' && t.path && pathIdentity(resolveWorkspacePath(project, t.path)) === target);
  }
  function showTab(tab: EditorTab) {
    const existing = tab.mode !== 'diff' && existingFile(tab.path);
    store.tabs({ kind: 'open', tab: existing || tab });
    route.set('workbench');
  }
  function newDocument() {
    if (!ports.newDocument) return;
    const names = new Set(allTabs().map(t => t.title.toLowerCase()));
    let name = 'UNTITLED.ocdocument';
    for (let n = 2; names.has(name.toLowerCase()); ++n) name = 'UNTITLED-' + n + '.ocdocument';
    showTab(ports.newDocument(name));
  }
  let selection = 0;
  function activateTab(id: string, pane: number) {
    ++selection;
    if (store.workspace().activePane === pane && current()?.id === id) return;
    store.tabs({ kind: 'activate', id }, pane);
  }
  function requestFile(path: string | undefined, preview: boolean) {
    const project = store.project();
    const selected = selection;
    const stale = () => project !== store.project() || selected !== selection;
    // Tree activation can arrive before the first click resolves (also true for Enter).
    // Serialize both intents and reuse the session instead of dropping the second click.
    return exclusive(async () => {
      if (stale()) return;
      const opened = existingFile(path ?? '') ?? await ports.openFile?.(path);
      if (!opened || stale()) return;
      const tab = opened.mode === 'diff' ? opened : existingFile(opened.path) ?? opened;
      const ws = store.workspace();
      const views = ws.panes.filter(group => group.tabs.some(item => item.id === tab.id));
      const pane = views.length === 1 ? ws.panes.indexOf(views[0]!) : ws.activePane;
      const temporary = preview && !tab.pinned && tab.mode !== 'diff' && views.length < 2 && !ports.session?.(tab.id)?.dirty;
      const old = ws.previewId;
      // Re-read the old session *after* opening succeeded: edits may have arrived during the read.
      const replace = temporary && old && old !== tab.id && !ports.session?.(old)?.dirty;
      if (replace) await ports.release?.([old]);
      store.updateWorkspace(state => {
        const opened = changeTabs(state, { kind: 'open', tab, preview: temporary }, pane);
        return replace ? closePreview(opened, old) : opened;
      });
      // The collaboration sidebar shares this editor. Only an explicit file picker leaves it.
      if (!path || route() !== 'collaboration') route.set('workbench');
    }, !!path);
  }
  const openFile = (path?: string) => requestFile(path, false);
  const openPreviewFile = (path: string) => requestFile(path, true);
  async function fileAction(action: WorkspaceFileAction, key = '', name?: string): Promise<string | void> {
    if (action === 'trash') return trashEntries([key]);
    let path: string | void = undefined;
    await exclusive(async () => {
      path = await ports.fileAction?.(action, key, name);
    });
    return path;
  }
  function trashEntries(keys: readonly string[]) {
    const epoch = projectEpoch;
    return exclusive(async () => {
      if (!ports.fileAction || epoch !== projectEpoch) return;
      const root = store.project();
      const targets = projectTrashRoots(root, keys);
      const belongs = (path: string, target: string) => !!path && isSameOrDescendantIdentity(resolveWorkspacePath(root, path), target);
      const affected = allTabs().filter(tab => targets.some(target => belongs(tab.path, target)));
      if (!await approve(affected, 'trash')) return;
      for (const target of targets) {
        if (epoch !== projectEpoch) return;
        await ports.fileAction('trash', target);
        if (epoch !== projectEpoch) return;
        const ids = affected.filter(tab => belongs(tab.path, target)).map(tab => tab.id);
        if (ids.length) await ports.release?.(ids);
        if (epoch !== projectEpoch) return;
        store.updateWorkspace(ws => {
          let next = ws;
          for (let pane = ws.panes.length - 1; pane >= 0; --pane) {
            for (const id of ids) next = changeTabs(next, { kind: 'close', id }, pane);
          }
          return { ...next, expandedDirectories: next.expandedDirectories.filter(dir => !belongs(dir, target)) };
        });
      }
    });
  }
  // Serialize drops with project switches and close review. A queued drop must
  // not run against a replacement workspace, even if it reopened the same path.
  function moveEntries(moves: readonly WorkspaceMoveEntry[]) {
    const move = ports.moveEntry;
    const epoch = projectEpoch;
    return exclusive(async () => {
      if (!move) return;
      let failed = 0;
      for (const { from, to } of moves) {
        if (epoch !== projectEpoch) return;
        try { await move(from, to); }
        catch (error) {
          ++failed;
          publishAppOutput({ severity: 'error', message: 'OC-E2008 ' + from + ': ' + String(error) });
        }
      }
      if (failed && epoch === projectEpoch) notifications.notifyWarning(t('app.notifications.moveRejected', { count: failed }));
    }, true);
  }
  function importFiles(uris: readonly string[], directory: string) {
    const epoch = projectEpoch;
    return exclusive(async () => {
      if (!ports.importFiles || epoch !== projectEpoch) return;
      const result = await ports.importFiles(uris, directory);
      if (epoch !== projectEpoch) return;
      if (!result) {
        notifications.notifyWarning(t('app.notifications.externalDropRejected'));
        return;
      }
      const { added, failed } = result;
      for (const item of failed) publishAppOutput({ severity: 'error', message: 'OC-E2009 ' + item.path + ': ' + item.message });
      if (added.length) notifications.notifySuccess(t('app.notifications.externalDropCopied', { count: added.length }));
      if (failed.length) notifications.notifyWarning(t('app.notifications.externalDropFailed', { count: failed.length }));
      if (!added.length && !failed.length) notifications.notifyWarning(t('app.notifications.externalDropSkipped'));
    }, true);
  }
  function external(uris: readonly string[]) {
    return exclusive(async () => {
      if (!uris.length || !bridge.openExternal) return;
      for (const uri of uris) {
        try {
          const opened = await bridge.openExternal([uri]);
          if (!opened || (opened.project && !await activate(opened.project))) continue;
          opened.tabs?.forEach(showTab);
        } catch (reason) { fail(reason); }
      }
    }, true);
  }
  function command(action: ShellCommand) {
    if (busy() || review() || releaseNotesOpen()) return;
    const tab = current();
    const page = route();
    if (action === 'about' || action === 'new' || action === 'templates' || action === 'settings') {
      if (page !== 'about' && page !== 'create-project' && page !== action) returnRoute.set(page);
    }
    switch (action) {
      case 'open-project': return void openProject();
      case 'close-project': return void closeProject();
      case 'open-file': return void openFile();
      case 'new-open-card': return void run(newDocument);
      case 'welcome': route.set('welcome'); return;
      case 'workbench': route.set('workbench'); return;
      case 'market': case 'test': route.set(action); return;
      case 'updates': return void run(() => bridge.settings?.onCheckUpdates?.());
      case 'auto-save': {
        const settings = store.state().settings;
        return store.updateSettings({ ...settings, autoSave: !settings.autoSave });
      }
      case 'settings': case 'about':
        dialog.set(null); route.set(action); return;
      case 'collaboration': case 'export':
        if (!store.project()) return;
        if (action === 'collaboration') tutorials.completeStep('workbench', 'collaboration');
        if (action === 'export' && !ports.exportPage) return ports.navigate?.('export');
        if (page === action) return;
        route.set(action);
        return ports.navigate?.(action);
      case 'sidebar': {
        const next = !sidebarVisible();
        expandedOnNarrow.set(narrow() && next);
        return store.updateLayout({ sidebarCollapsed: !next });
      }
      case 'bottom': {
        previewBottom.set(false);
        return store.updateLayout({ bottomCollapsed: !layout().bottomCollapsed, bottomPinned: false });
      }
      case 'inspector': return store.updateLayout({ inspectorCollapsed: !layout().inspectorCollapsed });
      case 'fullscreen': if (!fullscreenPending()) fullscreen.set(!fullscreen()); return;
      case 'notifications': noticeOpen.set(!noticeOpen()); return;
      case 'tutorial': tutorials.start(route() === 'welcome' ? 'overview' : 'workbench'); return;
      case 'close-tab': if (tab) void closeTab(tab.id, store.workspace().activePane); return;
      case 'split': if (tab) store.tabs({ kind: 'split', id: tab.id, direction: 'vertical' }); return;
      case 'undo': case 'redo': return void run(() => editor(action));
      case 'save': case 'save-as': return void exclusive(() => editor(action));
      case 'save-all': return void exclusive(async () => {
        for (const item of allTabs()) if (ports.session?.(item.id)?.dirty && !await editor('save', item)) break;
      });
      case 'new': case 'templates':
        dialog.set(null);
        if (store.project()) return void closeProject('create-project');
        tutorials.completeStep('overview', 'new-project');
        route.set('create-project');
        return;
      default: dialog.set(action);
    }
  }
  async function requestClose(close: () => void) {
    await exclusive(async () => {
      if (!await approve(allTabs())) return;
      await store.flush();
      close();
    });
  }
  return {
    bridge, ports, store, route, dialog, review, busy, error, noticeOpen, taskOpen, releaseNotesOpen, externalDropOverTree,
    fullscreen, layout, current, materialAvailable,
    notifications, tutorials, tips, targets, anchor, highlights, sidebarVisible,
    bottomVisible, expandBottom, leaveBottom, narrow, expandedOnNarrow, sidebarFilters, dispose,
    allTabs, snapshots, refreshRecent, fail, run, exclusive, editor, approve, closeTab, activateTab, keepPreview, openPreviewFile,
    acceptProject, openProject, closeProject, resetProjectWorkspace, openFile, fileAction, trashEntries, moveEntries, importFiles,
    external, command, requestClose,
    fullscreenPending, returnRoute,
    closePage: () => {
      if (tutorials.session()?.tutorialId === 'welcome') tutorials.exit();
      route.set(returnRoute());
    },
    closeReleaseNotes: () => {
      releaseNotesOpen.set(false);
      store.updateSettings({ ...store.state().settings, seenReleaseNotesVersion: OPEN_CARD_VERSION });
    },
  };
}
export type ShellController = ReturnType<typeof createShellController>;
