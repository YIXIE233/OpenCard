import { cleanup, Clipboard, computed, effect, platform, signal } from 'nsh';
import { Application, FileDialog } from 'nsh/desktop';
import { OpenCardNative } from 'opencard-native';
import { findProjectWorkspaceState } from '../features/app-state';
import type { SettingsState, SettingsCacheUsage } from '../features/settings/model';
import { createShellController } from '../features/shell/controller';
import type { ShellBridge } from '../features/shell/ports';
import { createFeedbackReceiptStore } from '../features/feedback/feedbackReceipts';
import type { FeedbackReceiptRecord } from '../features/feedback/feedbackReceipts';
import { pathIdentity, resolveWorkspacePath, relativeWorkspacePath } from '../features/workspace/workspacePaths';
import { resolveEditorType } from '../features/workspace/editorResolver';
import { getLocale, t } from '../foundation/i18n';
import { createUserLocales } from './nativeLocales';
import { basename, entries, explorer, importPackage, join, localPath, normalize, projectRoot, recentSnapshot,
  tabFor, templates } from './nativeFiles';
import { nativeStorage } from './nativeStorage';
import { sessions } from './sessions';
import { nativeEditorRegistry } from './nativeEditorRegistry';
import { nativeGit } from './nativeGit';
import { nativeExports } from './nativeExports';

interface Envelope {
  lane: string; kind: string; path: string; jobId: string; completed: string; total: string;
  paths?: readonly { path: string }[];
  needsFullRescan?: boolean;
}
interface Desktop { home: string; icons: string; notes: string }

export function nativeAppBridge(temporary = false, reportIdle?: (status: string) => void) {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  const desktop: Desktop = JSON.parse(ws.desktop(temporary));
  const home = normalize(desktop.home);
  const root = signal('');
  const settings = (): SettingsState => shell.store.state().settings;
  const docs = sessions(ws, root, home, () => settings().historyEntryLimit, (id, title) => {
    shell.store.updateWorkspace(state => ({
      ...state, panes: state.panes.map(p => ({ ...p, tabs: p.tabs.map(tab => tab.id === id ? { ...tab, title } : tab) })),
    }));
  });
  const tree = explorer(ws, root, () => settings().hideDotFiles, (from, name) => {
    const next = docs.renameEntry(shell.store.workspace(), from, name);
    shell.store.updateWorkspace(() => next);
    return next.expandedDirectories;
  });
  const resourceMenu = computed(() => {
    tree.files();
    if (!root()) return [];
    return ['locale.json', 'fonts/fonts.json', 'fonts.json', 'icons', 'blocks/blocks.json', 'manifest.json']
      .map(name => '.opencard/' + name).filter(key => ws.fileKind(join(root(), key)))
      .map(key => {
        const { labelKey, icon } = resolveEditorType(key, root());
        return { key, icon, title: t(labelKey) };
      });
  });
  const catalog = templates(ws, home);
  // Isolated hosts substitute native pickers; project creation and file I/O still use the production ports.
  if (temporary) catalog.host.pickParentDirectory = async () => home;
  const git = nativeGit(docs, () => shell);
  const exports = nativeExports(docs, () => shell, temporary);
  const records = signal<FeedbackReceiptRecord[]>([]);
  let live = true;
  const storage = nativeStorage(ws, home, desktop.notes, temporary);
  const receipts = createFeedbackReceiptStore(storage.feedback);
  const locales = createUserLocales(ws, join(home, 'locales'), () => settings().language);
  const cache = signal<SettingsCacheUsage | undefined>(undefined);
  const fonts = signal<string[]>([]);
  const refresh = (batches: readonly Envelope[]) => {
    if (!root()) return;
    const full = batches.some(e => e.needsFullRescan || !e.paths?.length);
    tree.refresh(full ? undefined : batches.flatMap(e => e.paths!.map(change => change.path)));
    git.refresh();
  };
  async function addPackage(path?: string) {
    const current = tree.captureProject();
    if (!current()) return;
    const picked = path ?? await FileDialog.openFile({
      title: t('packageManager.add'), filters: [{ name: 'OpenCard', extensions: ['ocpack'] }],
    });
    if (!picked) return;
    const source = normalize(picked);
    try {
      if (await tree.installProjectPackage(source, current) && current()) {
        shell.notifications.notifySuccess(t('packageManager.added', { name: basename(source) }));
      }
    } catch (error) {
      if (current()) shell.notifications.notifyAppError('OC-E3016', { path: source, error }, getLocale());
    }
  }
  let receive: ((uris: readonly string[]) => void) | undefined;
  const pending: string[] = [];
  const send = (uris: string[]) => {
    if (receive) receive([...new Set(uris)]);
    else pending.push(...uris);
  };
  const bridge: ShellBridge = {
    linuxRenderer: () => OpenCardNative.linuxRenderer(),
    persistence: storage.persistence, templates: catalog.host, tasks: exports.tasks,
    workspace: {
      files: tree.files, expand: tree.expand, fileAction: tree.fileAction, loadProjectTree: tree.loadProjectTree,
      projectPackages: tree.projectPackages,
      addProjectPackage: () => addPackage(),
      moveEntry(from, to) {
        const next = docs.moveEntry(shell.store.workspace(), from, to);
        shell.store.updateWorkspace(() => next);
        tree.reset(next.expandedDirectories, [from, to]);
      },
      session: docs.session, editorCommand: docs.editorCommand, release: docs.release,
      newDocument: docs.newDocument,
      async saveCardAs(tab, saveAs) {
        const destination = temporary ? join(root() || home, tab.title) : await FileDialog.saveFile({
          title: t(saveAs ? 'app.dialogs.saveFileAs' : 'app.dialogs.saveFile'),
          directory: root() || undefined, fileName: tab.title, filters: [{ name: 'OpenCard', extensions: ['ocdocument'] }],
        });
        if (!destination || !live) return;
        const saved = tabFor(root(), destination);
        const tabs = shell.allTabs();
        if (!tabs.some(t => t.id === tab.id)) return;
        const key = pathIdentity(docs.path(saved));
        if (tabs.some(t => t.id !== tab.id && t.mode !== 'diff' && t.path && pathIdentity(docs.path(t)) === key)) {
          throw new Error('Destination already has an open editor');
        }
        // Keep the draft's unique id through close review and across split views.
        if (!tab.path || tab.id !== tab.path) saved.id = tab.id;
        docs.bindCard(tab, saved);
        if (root()) void shell.run(() => tree.refresh([destination]));
        return saved;
      },
      gitPanel: git.Panel, gitStatus: git.gitStatus, branch: git.branch,
      exportPage: exports.Page, hasActiveExportProfile: () => !!exports.selected(),
      needsGitInitialization: git.needsInitialization, importFiles: tree.importFiles,
      menus: () => ({ view: { items: resourceMenu(), select: key => void shell.openFile(key) } }),
      openProfile() {
        const profiles = entries(ws, join(root(), '.opencard/exports')).filter(e => e.name.endsWith('.json'));
        const first = profiles.find(e => e.name === exports.selected() + '.json') ?? profiles[0];
        if (first) void shell.openFile('.opencard/exports/' + first.name);
        else shell.command('export');
      },
      async openFile(path) {
        const target = path ?? (temporary && exports.selected() ? '.opencard/exports/' + exports.selected() + '.json'
          : await FileDialog.openFile({ directory: root() || undefined }));
        if (!target) return;
        const absolute = resolveWorkspacePath(root(), target);
        if (!root() || !relativeWorkspacePath(root(), absolute)) {
          queueMicrotask(() => { if (live) void shell.external([absolute]); });
          return;
        }
        return tabFor(root(), target);
      },
      navigate(space) {
        if (space === 'collaboration') {
          if (!shell.sidebarVisible()) shell.command('sidebar');
        }
      },
    },
    editors: nativeEditorRegistry(docs, () => shell),
    async openTutorial() {
      const project = await catalog.tutorial();
      await shell.openProject(project.path);
      if (shell.store.project() === project.path) await shell.openFile(project.entry);
    },
    copyText(text) { void shell.run(() => Clipboard.writeText(text)); },
    async chooseFolder(directory) { return (await FileDialog.openFolder({ directory })) ?? undefined; },
    canOpenProject: path => ws.fileKind(path) === 'directory',
    async openProject(path) {
      await ws.activateProject(path);
      await docs.forgetClosedProjectSessions();
      git.reset();
      root.set(normalize(path));
      exports.selected.set('');
      git.activate();
      const state = findProjectWorkspaceState(shell.store.state().projects.workspaces, path);
      tree.reset(state?.expandedDirectories ?? [], 'activated');
      const config = join(path, '.opencard/project.json');
      let name = basename(path);
      try { if (ws.fileKind(config)) name = JSON.parse(ws.readProjectConfig()).name || name; }
      catch (error) { shell.fail(error); }
      return { path: root(), name };
    },
    async closeProject() {
      git.reset();
      await docs.clear(true);
      ws.closeProject();
      root.set('');
      tree.reset([]);
    },
    recentSnapshot: path => recentSnapshot(ws, path),
    reveal: path => ws.revealPath(path),
    subscribeOpen(listener) {
      receive = listener;
      // A test host supplies its own temporary directory on argv, not an external project.
      if (temporary) return () => { receive = undefined; };
      const enqueue = (paths: string[]) => {
        ws.enqueueExternalOpen(JSON.stringify(paths));
        ws.drainExternalOpenRequests();
      };
      const offFiles = Application.on('openFiles', e => enqueue(e.paths));
      const offLaunch = Application.on('secondInstance', e => enqueue(e.args.map(arg =>
        /^file:/i.test(arg) ? arg : resolveWorkspacePath(e.cwd, arg))));
      if (pending.length) send(pending.splice(0));
      return () => { receive = undefined; offFiles(); offLaunch(); };
    },
    async openExternal(uris) {
      const first = localPath(ws, uris[0]!);
      const kind = ws.fileKind(first);
      if (kind !== 'file' && kind !== 'directory') return;
      if (kind === 'file' && /\.octemplate$/i.test(first)) {
        await catalog.host.importTemplate(first);
        shell.route.set('create-project');
        return;
      }
      if (kind === 'file' && /\.ocpack$/i.test(first)) {
        if (root()) await addPackage(first);
        else {
          await importPackage(ws, first, join(home, 'packages'));
          shell.route.set('create-project');
        }
        return;
      }
      const path = kind === 'directory' ? first : root() && relativeWorkspacePath(root(), first)
        ? root() : projectRoot(ws, first);
      const tabs = kind === 'file' ? [tabFor(path, first)] : [];
      return { project: { path }, tabs };
    },
    settings: {
      get releaseNotes() { return storage.releaseNotes(); },
      get fonts() { return fonts(); },
      get cacheUsage() { return cache(); },
      get locales() { return locales.options(); },
      onRefreshLocales: () => void shell.run(locales.refresh),
      onResetProjectWorkspace: () => tree.reset([]),
      onCopyTheme: text => bridge.copyText!(text),
      onReadTheme: () => Clipboard.readText().catch(() => null),
      onOpenLocaleFolder() {
        const path = join(home, 'locales');
        ws.fileAction('mkdir', path, '');
        ws.openPath(path);
      },
      onOpenExternal: url => void shell.run(() => ws.openExternalUrl(url)),
      onClearCache() {
        void shell.run(() => { ws.clearAppCache(); return measure(); });
      },
      onCheckUpdates() {
        const state = storage.update();
        bridge.settings!.updateAvailableVersion = typeof state.availableVersion === 'string' ? state.availableVersion : undefined;
        bridge.settings!.updateMessage = typeof state.message === 'string' ? state.message : OpenCardNative.version();
      },
    },
    feedback: {
      configured: false,
      history: {
        get records() { return records(); },
        onRefresh: () => void shell.run(loadReceipts),
        onMarkRead: item => void shell.run(async () => {
          if (item.officialResponse) await receipts.markResponseRead(item.reportId, item.officialResponse.updatedAt);
          await loadReceipts();
        }),
        onDelete: item => void shell.run(async () => { await receipts.remove(item.reportId); await loadReceipts(); }),
      },
      async onSubmit() { throw new Error('Feedback service is not configured'); },
    },
    reportError: message => console.error(message),
  };
  const shell = createShellController({ bridge });
  const depth = computed(() => settings().customBlockMaxDepth);
  const nodes = computed(() => settings().customBlockMaxNodes);
  effect(() => {
    ws.setRenderLimits(depth(), nodes());
  });
  async function loadReceipts() { records.set(await receipts.list()); }
  async function measure() {
    const dirs = ['snapshots', 'network', 'staged'].map(name => join(home, 'cache/' + name));
    const sizes: number[] = JSON.parse(await ws.measureDirectoriesBytes(JSON.stringify(dirs))).map(Number);
    if (live) cache.set({ packages: sizes[0]!, network: sizes[1]!, staged: sizes[2]!,
      directories: dirs.map((path, i) => ({ path, bytes: sizes[i]! })) });
  }
  void shell.run(locales.refresh);
  void shell.run(loadReceipts);
  void shell.run(measure);
  void shell.run(async () => {
    const families = JSON.parse(await ws.listSystemFontFamilies());
    if (live) fonts.set(families);
  });
  if (!temporary && platform.os === 'windows') void shell.run(() => ws.registerFileTypeIcons(desktop.icons));
  const loop = (async () => {
    while (live) {
      const raw = await stream.nextBatch();
      if (!raw || !live) break;
      const batch: Envelope[] = JSON.parse(raw);
      const open = batch.filter(e => e.kind === 'openRequest').map(e => e.path);
      if (open.length && !temporary) send(open);
      const batches = batch.filter(e => e.lane === 'pathBatch');
      if (batches.length) await shell.run(() => refresh(batches));
      for (const item of batch) {
        if (item.lane === 'latestProgress') exports.progress(item.jobId, item.completed, item.total);
      }
    }
  })().catch(e => { if (live) shell.fail(e); });
  const sample = temporary ? stream.idleSample().then(raw => {
    if (!live) return;
    const { polls, wakes } = JSON.parse(raw);
    const window = JSON.parse(OpenCardNative.windowBackdropInfo());
    const mode = window.hwnd ? 'backdrop-' + window.backdrop + '-dxc-' + !!window.dxc : 'headless';
    console.log('OpenCard startup:', raw, JSON.stringify(window));
    reportIdle?.('idle-' + polls + '-' + wakes + '-' + mode);
  }) : undefined;
  cleanup(() => {
    live = false;
    tree.dispose();
    locales.dispose();
    stream.close();
    void Promise.all([loop, sample, exports.dispose(), shell.store.flush()]).finally(async () => {
      try { await docs.clear(); }
      finally { git.dispose(); ws.dispose(); stream.dispose(); }
    });
  });
  return shell;
}
