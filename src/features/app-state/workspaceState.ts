export const EDITOR_IDS = [
  'monaco', 'card-designer', 'ocstate-editor', 'image-preview', 'pdf-preview', 'project-config',
  'font-registry', 'icon-registry', 'custom-block-registry', 'package-manifest', 'package-manager',
  'font-preview', 'unsupported-file', 'gitignore', 'dictionary',
] as const;
export type EditorId = typeof EDITOR_IDS[number];
export interface EditorTab {
  id: string;
  title: string;
  path: string;
  editorId: EditorId;
  pinned?: boolean;
  mode?: 'diff' | 'edit';
}
export interface EditorPane {
  tabs: readonly EditorTab[];
  active: string;
}
// Blank cards and files saved outside the project belong to the running application.
export function detachedCard(tab: EditorTab) {
  return tab.editorId === 'card-designer' && tab.mode !== 'diff' && (!tab.path || /^(?:[a-z]:)?\//i.test(tab.path));
}

export function projectEditors(ws: WorkspaceState) {
  if (!ws.panes.some(p => p.tabs.some(detachedCard))) return ws;
  const panes = ws.panes.map(p => ({ ...p, tabs: p.tabs.filter(tab => !detachedCard(tab)) }));
  return normalizeWorkspaceState({ ...ws, panes });
}
export interface ProjectWorkspaceSidebarState {
  collapsedLists: string[];
  listWeights: Record<string, number>;
}
export interface ProjectPackageBuilderState {
  name: string;
  title: string;
  author: string;
  version: string;
  fontFamilyKeys: string[];
  fontCompositionKeys: string[];
  iconSeriesKeys: string[];
  customBlockKeys?: string[];
  imagePaths: string[];
  otherPaths?: string[];
}
export interface WorkspaceState {
  expandedDirectories: string[];
  sidebar?: ProjectWorkspaceSidebarState;
  projectProfile?: { collapsedSections: string[] };
  packageBuilder?: ProjectPackageBuilderState;
  panes: readonly EditorPane[];
  activePane: number;
  /** One replaceable session across the workbench, independent of the tab's pin/sort order. */
  previewId?: string;
  split: 'horizontal' | 'vertical';
  ratio: number;
}
export type ProjectWorkspaceState = WorkspaceState;
type States = Record<string, WorkspaceState>;

export function record(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}
export function clean(raw: unknown) {
  return typeof raw === 'string' && !/[\u0000-\u001f\u007f]/.test(raw) ? raw : '';
}
export function projectKey(raw: unknown) {
  const path = clean(raw).trim().replace(/\\/g, '/');
  return /^(?:[a-z]:)?\/$/i.test(path) ? path : path.replace(/\/+$/, '');
}
export function projectIdentity(raw: unknown) {
  const path = projectKey(raw);
  return /^(?:[a-z]:\/|\/\/)/i.test(path) ? path.toLowerCase() : path;
}
export function bounded(raw: unknown, fallback: number, min: number, max: number) {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(min, Math.min(max, raw)) : fallback;
}
function names(raw: unknown, path = false) {
  if (!Array.isArray(raw)) return [];
  const values = raw.map(item => path ? projectKey(item).replace(/^\/+/, '') : clean(item).trim());
  return [...new Set(values.filter(Boolean))];
}
function normalizeBuilder(raw: unknown): ProjectPackageBuilderState | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const b = record(raw);
  return {
    name: clean(b.name), title: clean(b.title), author: clean(b.author), version: clean(b.version),
    fontFamilyKeys: names(b.fontFamilyKeys, true), fontCompositionKeys: names(b.fontCompositionKeys, true),
    iconSeriesKeys: names(b.iconSeriesKeys, true), customBlockKeys: names(b.customBlockKeys, true),
    imagePaths: names(b.imagePaths, true), otherPaths: names(b.otherPaths, true),
  };
}

function normalizePane(raw: unknown): EditorPane {
  const pane = record(raw);
  const seen = new Set<string>();
  const tabs: EditorTab[] = [];
  for (const item of Array.isArray(pane.tabs) ? pane.tabs : []) {
    const tab = record(item);
    const id = clean(tab.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    tabs.push({
      id, title: clean(tab.title) || id, path: clean(tab.path),
      editorId: EDITOR_IDS.find(k => k === tab.editorId) ?? 'unsupported-file',
      pinned: tab.pinned === true, mode: tab.mode === 'diff' ? 'diff' : 'edit',
    });
  }
  tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned));
  return { tabs, active: tabs.find(tab => tab.id === pane.active)?.id ?? tabs[0]?.id ?? '' };
}

export function normalizeWorkspaceState(raw?: unknown): WorkspaceState {
  const state = record(raw);
  const sidebar = record(state.sidebar);
  const collapsedLists = names(sidebar.collapsedLists);
  const listWeights = Object.fromEntries(Object.entries(record(sidebar.listWeights))
    .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v > 0)) as Record<string, number>;
  const collapsedSections = names(record(state.projectProfile).collapsedSections);
  const panes = (Array.isArray(state.panes) ? state.panes : []).slice(0, 2).map(normalizePane).filter(p => p.tabs.length);
  if (!panes.length) panes.push({ tabs: [], active: '' });
  const views = panes.flatMap(pane => pane.tabs.filter(tab => tab.id === state.previewId));
  const preview = views.length === 1 ? views[0] : undefined;
  return {
    expandedDirectories: names(state.expandedDirectories, true),
    ...(collapsedLists.length || Object.keys(listWeights).length ? { sidebar: { collapsedLists, listWeights } } : {}),
    ...(collapsedSections.length ? { projectProfile: { collapsedSections } } : {}),
    ...(state.packageBuilder ? { packageBuilder: normalizeBuilder(state.packageBuilder) } : {}),
    panes, activePane: state.activePane === 1 && panes.length > 1 ? 1 : 0,
    ...(preview && !preview.pinned && preview.mode === 'edit' ? { previewId: preview.id } : {}),
    split: state.split === 'horizontal' ? 'horizontal' : 'vertical',
    ratio: bounded(state.ratio, 0.5, 0.2, 0.8),
  };
}

function workspaceKey(states: States, path: string) {
  const identity = projectIdentity(path);
  return identity ? Object.keys(states).find(key => projectIdentity(key) === identity) : undefined;
}
export function findProjectWorkspaceState(states: States, path: string): WorkspaceState | undefined {
  const key = workspaceKey(states, path);
  return key ? states[key] : undefined;
}
export function cloneProjectWorkspaceState(state?: WorkspaceState) {
  return normalizeWorkspaceState(state);
}
export function updateProjectWorkspaceState(states: States, path: string, update: (state: WorkspaceState) => WorkspaceState) {
  const key = workspaceKey(states, path) ?? projectKey(path);
  if (!key) return states;
  const state = update(cloneProjectWorkspaceState(findProjectWorkspaceState(states, key)));
  return { ...states, [key]: normalizeWorkspaceState(state) };
}

export type TabAction =
  | { kind: 'open'; tab: EditorTab; preview?: boolean }
  | { kind: 'activate' | 'pin' | 'close' | 'closeOthers'; id: string }
  | { kind: 'reorder'; id: string; target: string }
  | { kind: 'split'; id: string; direction: WorkspaceState['split'] };

export function changeTabs(state: WorkspaceState, action: TabAction, index = state.activePane): WorkspaceState {
  const pane = state.panes[index];
  if (!pane) return state;
  const id = action.kind === 'open' ? action.tab.id : action.id;
  const at = pane.tabs.findIndex(tab => tab.id === id);
  const tab = pane.tabs[at];
  if (!tab && action.kind !== 'open') return state;
  const panes = [...state.panes];
  let active = pane.active;
  let tabs = [...pane.tabs];
  let previewId = state.previewId;
  switch (action.kind) {
    case 'activate': active = id; break;
    case 'open':
      if (at < 0) tabs.push(action.tab);
      if (action.preview) previewId = id;
      else if (previewId === id) previewId = undefined;
      active = id;
      break;
    case 'pin':
      if (previewId === id) previewId = undefined;
      tabs[at] = { ...tab!, pinned: !tab!.pinned };
      break;
    case 'close':
      if (previewId === id) previewId = undefined;
      tabs.splice(at, 1);
      if (active === id) active = (tabs[at] ?? tabs[at - 1])?.id ?? '';
      break;
    case 'closeOthers':
      if (previewId !== id && tabs.some(t => t.id === previewId && !t.pinned)) previewId = undefined;
      tabs = tabs.filter(t => t.id === id || t.pinned);
      active = id;
      break;
    case 'reorder': {
      const to = tabs.findIndex(t => t.id === action.target);
      if (to < 0 || to === at || !!tab!.pinned !== !!tabs[to]!.pinned) return state;
      tabs.splice(at, 1);
      tabs.splice(to, 0, tab!);
      break;
    }
    case 'split': {
      const other = 1 - index;
      const items = panes[other]?.tabs ?? [];
      panes[other] = { tabs: items.some(t => t.id === id) ? items : [...items, tab!], active: id };
      if (previewId === id) previewId = undefined;
      return { ...state, panes, previewId, activePane: other, split: action.direction };
    }
  }
  panes[index] = { tabs, active };
  if (!tabs.length && panes.length === 2) panes.splice(index, 1);
  const activePane = action.kind === 'close' ? state.activePane : index;
  return { ...state, panes, previewId, activePane: Math.min(activePane, panes.length - 1) };
}

export function closePreview(state: WorkspaceState, id = state.previewId) {
  if (!id) return state;
  const pane = state.panes.findIndex(group => group.tabs.some(tab => tab.id === id));
  return changeTabs(state, { kind: 'close', id }, pane);
}
