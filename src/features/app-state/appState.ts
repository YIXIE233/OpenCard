import { platform } from 'nsh';
import { normalizeSettings } from '../settings/model';
import type { SettingsState } from '../settings/model';
import { bounded, clean, normalizeWorkspaceState, projectIdentity, projectKey, record } from './workspaceState';
import type { WorkspaceState } from './workspaceState';

export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 420;
export const SIDEBAR_COLLAPSE_THRESHOLD = 168;
export const MAX_RECENT_PROJECTS = 8;
export function windowSizes(os: string = platform.os) {
  const mac = os === 'macos';
  return {
    initial: { width: mac ? 1280 : 1440, height: 720 },
    minimum: mac ? { width: 1280, height: 720 } : { width: 960, height: 600 },
  };
}
export interface RecentProject {
  path: string;
  name: string;
  cover?: string;
  pinned: boolean;
  lastOpened: number;
}
export interface AppState {
  layout: {
    sidebarWidth: number;
    sidebarCollapsed: boolean;
    exportSpread: boolean;
    docks: Record<string, Record<string, unknown>>;
    bottomCollapsed: boolean;
    bottomHeight: number;
    bottomTab: 'issues' | 'output';
    bottomPinned: boolean;
    inspectorCollapsed: boolean;
    inspectorWidth: number;
    inspectorSplit: number;
  };
  projects: {
    lastParentPath: string;
    recent: string[];
    metadata: Record<string, Omit<RecentProject, 'path'>>;
    workspaces: Record<string, WorkspaceState>;
    lastProject: string;
  };
  windowState: { width: number; height: number; maximized: boolean };
  settings: SettingsState;
  seenTutorials: string[];
  dismissedTips: string[];
}

export function readProjects(raw: unknown): AppState['projects'] {
  const p = record(raw);
  const metadata = record(p.metadata);
  const projects = new Map<string, RecentProject>();
  const workspaces = new Map<string, WorkspaceState>();
  for (const item of Array.isArray(p.recent) ? p.recent : []) {
    const path = projectKey(typeof item === 'string' ? item : record(item).path);
    const key = projectIdentity(path);
    if (!key || projects.has(key)) continue;
    const info = typeof item === 'string' ? record(metadata[key]) : record(item);
    projects.set(key, {
      path, name: clean(info.name) || path.split('/').pop() || path,
      cover: clean(info.cover) || undefined, lastOpened: bounded(info.lastOpened, 0, 0, Number.MAX_SAFE_INTEGER),
      pinned: info.pinned === true,
    });
  }
  const list = [...projects.values()].sort((a, b) => Number(b.pinned) - Number(a.pinned)).slice(0, MAX_RECENT_PROJECTS);
  for (const [path, value] of Object.entries(record(p.workspaces))) {
    if (!projectKey(path) || !value || typeof value !== 'object' || Array.isArray(value)) continue;
    workspaces.set(projectKey(path), normalizeWorkspaceState(value));
  }
  return {
    lastParentPath: clean(p.lastParentPath), lastProject: projectKey(p.lastProject),
    recent: list.map(item => item.path),
    metadata: Object.fromEntries(list.map(({ path, ...info }) => [projectIdentity(path), info])),
    workspaces: Object.fromEntries(workspaces),
  };
}
function ids(raw: unknown) {
  return Array.isArray(raw) ? [...new Set(raw.map(clean).filter(Boolean))] : [];
}
export function readLayout(raw: unknown): AppState['layout'] {
  const l = record(raw);
  const docks = Object.entries(record(l.docks)).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v));
  return {
      sidebarWidth: Math.round(bounded(l.sidebarWidth, 292, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH)),
      sidebarCollapsed: l.sidebarCollapsed === true, exportSpread: l.exportSpread === true,
      docks: Object.fromEntries(docks) as AppState['layout']['docks'],
      bottomCollapsed: l.bottomCollapsed !== false, bottomHeight: bounded(l.bottomHeight, 180, 1, 8000),
      bottomTab: l.bottomTab === 'output' ? 'output' : 'issues', bottomPinned: l.bottomPinned === true,
      inspectorCollapsed: l.inspectorCollapsed !== false, inspectorWidth: bounded(l.inspectorWidth, 292, 220, 620),
      inspectorSplit: bounded(l.inspectorSplit, 240, 60, 8000),
  };
}
export function normalizeAppState(raw: unknown): AppState {
  const state = record(raw);
  const w = record(state.windowState);
  const { initial, minimum } = windowSizes();
  return {
    layout: readLayout(state.layout),
    windowState: {
      width: bounded(w.width, initial.width, minimum.width, 32768),
      height: bounded(w.height, initial.height, minimum.height, 32768), maximized: w.maximized === true,
    },
    settings: normalizeSettings(state.settings), projects: readProjects(state.projects),
    seenTutorials: ids(state.seenTutorials ?? record(record(state.settings).tutorials).seen),
    dismissedTips: ids(state.dismissedTips),
  };
}
export function createDefaultAppState() {
  return normalizeAppState({});
}
export function recentProjects(projects: AppState['projects']): RecentProject[] {
  return projects.recent.map(path => ({ path, ...projects.metadata[projectIdentity(path)]! }));
}
export function withRecent(
  p: AppState['projects'], path: string, patch: Partial<Omit<RecentProject, 'path'>>, promote: boolean,
) {
  const key = projectIdentity(path);
  if (!key) return p;
  const metadata = { ...p.metadata, [key]: { ...p.metadata[key], ...patch } };
  const recent = promote ? [path, ...p.recent.filter(item => projectIdentity(item) !== key)] : p.recent;
  return readProjects({ ...p, recent, metadata });
}
