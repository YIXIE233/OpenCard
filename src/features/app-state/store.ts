import { computed, signal, Storage } from 'nsh';
import { normalizeAppState, readLayout, readProjects, recentProjects, SIDEBAR_COLLAPSE_THRESHOLD, withRecent } from './appState';
import type { AppState, RecentProject } from './appState';
import {
  changeTabs, closePreview, detachedCard, findProjectWorkspaceState, normalizeWorkspaceState, projectEditors,
  projectIdentity, projectKey, updateProjectWorkspaceState,
} from './workspaceState';
import type { TabAction, WorkspaceState } from './workspaceState';

export interface StatePersistence {
  load(): Promise<unknown>;
  save(snapshot: AppState): Promise<void>;
  flush?(): Promise<void>;
}
type Update = (state: AppState) => AppState;

export function nativeStatePersistence(key = 'opencard.app-state'): StatePersistence {
  return {
    async load() {
      const value = await Storage.getItem(key);
      return value === null ? {} : JSON.parse(value) as unknown;
    },
    save: snapshot => Storage.setItem(key, JSON.stringify(snapshot)),
  };
}

export function createAppStateStore(persistence?: StatePersistence, initial?: unknown) {
  const data = signal(normalizeAppState(initial));
  const isReady = signal(!persistence);
  const error = signal<string | null>(null);
  const project = signal('');
  const pending: Update[] = [];
  let initialization: Promise<void> | undefined;
  let writes = Promise.resolve();
  const state = () => data();
  const projects = computed(() => state().projects);
  const recent = computed(() => recentProjects(projects()));
  const empty = normalizeWorkspaceState();
  const standalone = signal(empty);
  const workspace = computed(() => project() ? findProjectWorkspaceState(state().projects.workspaces, project()) ?? empty : standalone());
  const activeTab = computed(() => {
    const ws = workspace();
    const pane = ws.panes[ws.activePane]!;
    return pane.tabs.find(tab => tab.id === pane.active);
  });

  function write(snapshot: AppState) {
    if (!persistence) return;
    const projects = snapshot.projects;
    const workspaces = Object.fromEntries(Object.entries(projects.workspaces).map(([key, ws]) => [key, projectEditors(ws)]));
    writes = writes.catch(() => {}).then(async () => {
      try { await persistence.save({ ...snapshot, projects: { ...projects, workspaces } }); error.set(null); }
      catch (cause) { error.set(String(cause)); throw cause; }
    });
    void writes.catch(() => {});
  }
  function initialize() {
    if (!persistence) return Promise.resolve();
    initialization ??= (async () => {
      try {
        const loaded = normalizeAppState(await persistence.load());
        data.set(pending.reduce((current, update) => update(current), loaded));
      } catch (cause) {
        error.set(String(cause));
      } finally {
        isReady.set(true);
        if (pending.length) write(state());
        pending.length = 0;
      }
    })();
    return initialization;
  }
  async function flush() {
    await initialize();
    await writes;
    await persistence?.flush?.();
  }
  function update(apply: Update) {
    const next = apply(state());
    if (next === state()) return;
    data.set(next);
    if (isReady()) write(next);
    else pending.push(apply);
  }
  function updateLayout(patch: Partial<AppState['layout']>) {
    update(current => ({ ...current, layout: readLayout({ ...current.layout, ...patch }) }));
  }
  function updateProjects(patch: Partial<AppState['projects']>) {
    update(current => ({ ...current, projects: readProjects({ ...current.projects, ...patch }) }));
  }
  function resizeSidebar(width: number) {
    updateLayout(width <= SIDEBAR_COLLAPSE_THRESHOLD ? { sidebarCollapsed: true } : { sidebarCollapsed: false, sidebarWidth: width });
  }
  function rememberRecentProject(path: string, info: Partial<Omit<RecentProject, 'path'>> = {}) {
    const patch = { lastOpened: Date.now(), ...info };
    update(current => ({ ...current, projects: withRecent(current.projects, path, patch, true) }));
  }
  function pinRecentProject(path: string, pinned: boolean) {
    update(current => ({ ...current, projects: withRecent(current.projects, path, { pinned }, false) }));
  }
  function forgetRecentProject(path: string) {
    const matches = (candidate: string) => projectIdentity(candidate) === projectIdentity(path);
    update(current => {
      const p = current.projects;
      const workspaces = Object.fromEntries(Object.entries(p.workspaces).filter(([key]) => !matches(key)));
      const recent = p.recent.filter(item => !matches(item));
      const lastProject = matches(p.lastProject) ? '' : p.lastProject;
      return { ...current, projects: readProjects({ ...p, workspaces, recent, lastProject }) };
    });
  }
  function detachCards() {
    const ws = workspace();
    const panes = ws.panes.map(p => ({ ...p, tabs: p.tabs.filter(detachedCard) }));
    if (project() && panes.some(p => p.tabs.length)) updateWorkspace(projectEditors);
    return normalizeWorkspaceState({ ...ws, panes });
  }
  function closeProject() {
    standalone.set(detachCards());
    project.set('');
  }
  function openProject(path: string, details?: Partial<Omit<RecentProject, 'path'>>) {
    const key = projectKey(path);
    if (!key) return;
    const patch = { lastOpened: Date.now(), ...details };
    const restoring = projectIdentity(key) !== projectIdentity(project());
    const detached = restoring ? detachCards() : empty;
    update(current => {
      const projects = withRecent(current.projects, key, patch, true);
      // Temporary views belong to the previous session, not the restored editor list.
      if (restoring && findProjectWorkspaceState(projects.workspaces, key)?.previewId) {
        projects.workspaces = updateProjectWorkspaceState(projects.workspaces, key, closePreview);
      }
      if (detached.panes[0]?.tabs.length) {
        projects.workspaces = updateProjectWorkspaceState(projects.workspaces, key, ws => {
          const panes = [...ws.panes];
          detached.panes.forEach((p, i) => {
            panes[i] = { tabs: [...(panes[i]?.tabs ?? []), ...p.tabs], active: p.active };
          });
          return { ...ws, panes, activePane: detached.activePane };
        });
      }
      return { ...current, projects: { ...projects, lastProject: key } };
    });
    project.set(key);
    standalone.set(empty);
  }
  function updateWorkspace(change: (current: WorkspaceState) => WorkspaceState, path = project()) {
    if (!path) {
      standalone.set(normalizeWorkspaceState(change(standalone())));
      return;
    }
    update(current => {
      const workspaces = updateProjectWorkspaceState(current.projects.workspaces, path, change);
      return { ...current, projects: { ...current.projects, workspaces } };
    });
  }
  function tabs(action: TabAction, pane?: number) {
    updateWorkspace(current => changeTabs(current, action, pane));
  }
  return {
    state, isReady: () => isReady(), error: () => error(), project: () => project(), workspace, activeTab, recent,
    initialize, flush, updateLayout, resizeSidebar, updateProjects, rememberRecentProject, pinRecentProject, forgetRecentProject,
    openProject, closeProject, updateWorkspace, tabs,
    updateSettings: (settings: AppState['settings']) => update(s => ({ ...s, settings })),
    updateWindow: (windowState: AppState['windowState']) => update(s => ({ ...s, windowState })),
    markTutorialSeen: (id: string) => update(s => s.seenTutorials.includes(id) ? s : { ...s, seenTutorials: [...s.seenTutorials, id] }),
    forgetTutorial: (id: string) => update(s => ({ ...s, seenTutorials: s.seenTutorials.filter(key => key !== id) })),
    dismissTip: (id: string) => update(s => s.dismissedTips.includes(id) ? s : { ...s, dismissedTips: [...s.dismissedTips, id] }),
  };
}
export type AppStateStore = ReturnType<typeof createAppStateStore>;
