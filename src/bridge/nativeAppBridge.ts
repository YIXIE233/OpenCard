import { cleanup, Clipboard, computed, platform, signal } from 'nsh';
import { Application, FileDialog } from 'nsh/desktop';
import { OpenCardNative } from 'opencard-native';
import type { AppState, StatePersistence } from '../features/app-state';
import { findProjectWorkspaceState } from '../features/app-state';
import { createShellController } from '../features/shell/controller';
import type { ShellBridge } from '../features/shell/ports';
import { createFeedbackReceiptStore } from '../features/feedback/feedbackReceipts';
import type { FeedbackReceiptRecord } from '../features/feedback/feedbackReceipts';
import { resolveWorkspacePath, relativeWorkspacePath } from '../features/workspace/workspacePaths';
import { resolveEditorType } from '../features/workspace/editorResolver';
import { t } from '../foundation/i18n';
import { basename, entries, explorer, join, normalize, projectRoot, tabFor, templates } from './nativeFiles';
import { sessions } from './sessions';
import { nativeEditorRegistry } from './nativeEditorRegistry';
import { nativeGit } from './nativeGit';
import { nativeExports } from './nativeExports';

interface Envelope {
  lane: string; kind: string; path: string; jobId: string; completed: string; total: string;
}
interface Desktop { home: string; icons: string; notes: string }

export function nativeAppBridge(temporary = false, reportIdle?: (status: string) => void) {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  const desktop: Desktop = JSON.parse(ws.desktop(temporary));
  const home = normalize(desktop.home);
  const root = signal('');
  const docs = sessions(ws, root, home);
  const tree = explorer(ws, root);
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
  const git = nativeGit(docs, () => shell);
  const exports = nativeExports(docs, () => shell);
  const records = signal<FeedbackReceiptRecord[]>([]);
  let live = true;
  let lastSettings = '';
  const read = (name: string, fallback: unknown) => {
    const file = join(home, name + '.json');
    return ws.fileKind(file) ? JSON.parse(ws.readFile(file)) : fallback;
  };
  const write = (name: string, content: unknown) => ws.fileAction('write', join(home, name + '.json'), JSON.stringify(content, null, 2));
  const receipts = createFeedbackReceiptStore({
    async load() { return read('feedback-receipts', { schemaVersion: 1, records: [] }); },
    async save(value) { write('feedback-receipts', value); },
  });
  const persistence: StatePersistence = {
    async load() {
      const app = read('app-state', { windowState: { width: 1440, height: 900 } });
      const defaults = { backdrop: platform.os === 'windows', ...(temporary ? { theme: 'dark', language: 'zh-CN' } : {}) };
      const settings = read('settings', app.settings ?? defaults);
      if (!ws.fileKind(join(home, 'feedback-receipts.json'))) write('feedback-receipts', { schemaVersion: 1, records: [] });
      if (!ws.fileKind(join(home, 'update-state.json'))) write('update-state', {});
      return { ...app, settings };
    },
    async save({ settings, ...state }: AppState) {
      const serialized = JSON.stringify(settings);
      if (serialized !== lastSettings) { write('settings', settings); lastSettings = serialized; }
      write('app-state', state);
    },
  };
  const refresh = () => { if (root()) { tree.refresh(); git.refresh(); } };
  let receive: ((uris: readonly string[]) => void) | undefined;
  const pending: string[] = [];
  const send = (uris: string[]) => {
    if (receive) receive([...new Set(uris)]);
    else pending.push(...uris);
  };
  const bridge: ShellBridge = {
    persistence, templates: catalog.host, tasks: exports.tasks,
    workspace: {
      files: tree.files, expand: tree.expand, fileAction: tree.fileAction,
      session: docs.session, editorCommand: docs.editorCommand, release: docs.release,
      gitPanel: git.Panel, gitVisible: git.showing, gitStatus: git.gitStatus, branch: git.branch,
      exportDialog: exports.Dialog,
      menus: () => ({ view: { items: resourceMenu(), select: key => void shell.openFile(key) } }),
      openProfile() {
        const first = entries(ws, join(root(), '.opencard/exports')).find(e => e.name.endsWith('.json'));
        if (first) void shell.openFile('.opencard/exports/' + first.name);
        else exports.visible.set(true);
      },
      async openFile(path) {
        const target = path ?? await FileDialog.openFile({ directory: root() || undefined });
        if (!target) return;
        const absolute = resolveWorkspacePath(root(), target);
        if (!root() || !relativeWorkspacePath(root(), absolute)) {
          queueMicrotask(() => { if (live) void shell.external([absolute]); });
          return;
        }
        return tabFor(root(), target);
      },
      navigate(space) {
        if (space === 'export') exports.visible.set(true);
        else {
          if (!shell.sidebarVisible()) shell.command('sidebar');
          git.showing.update(v => !v);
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
      await docs.clear();
      await ws.activateProject(path);
      root.set(normalize(path));
      git.showing.set(false);
      git.refresh();
      const state = findProjectWorkspaceState(shell.store.state().projects.workspaces, path);
      tree.reset(state?.expandedDirectories ?? []);
      const config = join(path, '.opencard/project.json');
      let name = basename(path);
      try { if (ws.fileKind(config)) name = JSON.parse(ws.readProjectConfig()).name || name; }
      catch (error) { shell.fail(error); }
      return { path: root(), name };
    },
    async closeProject() {
      await docs.clear();
      ws.closeProject();
      root.set('');
      git.showing.set(false);
      tree.reset([]);
    },
    recentSnapshot: path => ({ available: ws.fileKind(path) === 'directory' }),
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
      const offLaunch = Application.on('secondInstance', e => enqueue(e.args.map(arg => resolveWorkspacePath(e.cwd, arg))));
      if (pending.length) send(pending.splice(0));
      return () => { receive = undefined; offFiles(); offLaunch(); };
    },
    async openExternal(uris) {
      const files = uris.map(uri => normalize(decodeURI(uri.replace(/^file:\/\/\/(?=[A-Za-z]:)/, '').replace(/^file:\/\//, ''))))
        .filter(path => ws.fileKind(path));
      const first = files[0];
      if (!first) return;
      if (first.endsWith('.octemplate')) {
        await catalog.host.importTemplate(first);
        shell.dialog.set('templates');
        return;
      }
      const path = ws.fileKind(first) === 'directory' ? first : root() && relativeWorkspacePath(root(), first)
        ? root() : projectRoot(ws, first);
      const tabs = files.filter(file => ws.fileKind(file) === 'file' && relativeWorkspacePath(path, file))
        .map(file => tabFor(path, file));
      return { project: { path }, tabs };
    },
    settings: {
      releaseNotes: desktop.notes,
      onCopyTheme: text => bridge.copyText!(text),
      onReadTheme: () => Clipboard.readText().catch(() => null),
      onOpenLocaleFolder() {
        const path = join(home, 'locales');
        ws.fileAction('mkdir', path, '');
        ws.openPath(path);
      },
      onOpenExternal: path => ws.openPath(path),
      onClearCache() {
        const path = join(home, 'cache');
        if (ws.fileKind(path)) ws.trashPath(path);
        void shell.run(measure);
      },
      onCheckUpdates() {
        const state = read('update-state', {});
        bridge.settings!.updateAvailableVersion = state.availableVersion;
        bridge.settings!.updateMessage = state.message ?? OpenCardNative.version();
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
  async function loadReceipts() { records.set(await receipts.list()); }
  async function measure() {
    const dirs = ['packages', 'network', 'staged'].map(name => join(home, 'cache/' + name));
    const sizes: number[] = JSON.parse(await ws.measureDirectoriesBytes(JSON.stringify(dirs))).map(Number);
    bridge.settings!.cacheUsage = { packages: sizes[0]!, network: sizes[1]!, staged: sizes[2]!,
      directories: dirs.map((path, i) => ({ path, bytes: sizes[i]! })) };
  }
  void shell.run(loadReceipts);
  void shell.run(measure);
  void shell.run(async () => { bridge.settings!.fonts = JSON.parse(await ws.listSystemFontFamilies()); });
  if (!temporary && platform.os === 'windows') void shell.run(() => ws.registerFileTypeIcons(desktop.icons));
  const loop = (async () => {
    while (live) {
      const raw = await stream.nextBatch();
      if (!raw || !live) break;
      const batch: Envelope[] = JSON.parse(raw);
      const open = batch.filter(e => e.kind === 'openRequest').map(e => e.path);
      if (open.length && !temporary) send(open);
      if (batch.some(e => e.lane === 'pathBatch')) await shell.run(refresh);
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
    stream.close();
    void Promise.all([loop, sample, exports.dispose(), shell.store.flush()]).finally(async () => {
      try { await docs.clear(); }
      finally { git.dispose(); ws.dispose(); stream.dispose(); }
    });
  });
  return shell;
}
