import type { JSX, ViewRef } from 'nsh';
import type { OcActionMenuEntry, OcNodeCollection } from '../../components';
import type { ProjectPackageCatalog } from '../../components/editors/PackageModel';
import type { AppStateStore, EditorId, EditorTab, RecentProject, StatePersistence } from '../app-state';
import type { SettingsPorts, SettingsState } from '../settings';
import type { ProjectTemplateHost } from '../project-templates';
import type { FeedbackDialogProps } from '../feedback';
import type { TutorialStore } from '../tutorials';
import type { WorkspaceCopyResult } from '../workspace/workspaceController';

export type Result<T> = T | Promise<T>;
export type ProjectSummary = Pick<RecentProject, 'path'> & Partial<Pick<RecentProject, 'name' | 'cover'>>;
export interface SessionSummary {
  rev: string;
  dirty: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  line?: number;
  column?: number;
}
export interface EditorSlot {
  readonly pane: number;
  readonly tab: Readonly<EditorTab>;
  readonly project: string;
  readonly tutorials: TutorialStore;
  anchor(key: string): (node: ViewRef | null) => void;
  session(): SessionSummary | undefined;
  open(path: string): void;
  command(action: EditorCommand): void;
}
export type EditorRegistry = Partial<Record<EditorId, (props: EditorSlot) => JSX.Element>>;
export type EditorCommand = 'undo' | 'redo' | 'save' | 'save-as' | 'discard';
export type FileAction = 'rename' | 'trash' | 'reveal'
  | 'new-folder' | 'new-open-card' | 'new-text' | 'new-markdown' | 'new-state';
export type WorkspaceFileAction = FileAction | 'open-external';
export type ShellDialog = 'settings' | 'about' | 'updates' | 'new' | 'templates' | 'feedback' | 'history' | 'network' | 'logs';
export type ShellCommand = ShellDialog | 'open-project' | 'open-file' | 'new-open-card' | 'close-project' | 'welcome'
  | 'sidebar' | 'bottom' | 'inspector' | 'fullscreen' | 'notifications' | 'tutorial' | 'save-all' | 'auto-save' | 'close-tab'
  | 'split' | 'workbench' | 'collaboration' | 'export' | 'market' | 'test' | Exclude<EditorCommand, 'discard'>;
export interface ShellTask {
  key: string;
  title: string;
  progress: number;
  weight?: number;
  cancel?(): void;
}
export interface ShellMenuContribution {
  items: readonly OcActionMenuEntry[];
  select(key: string): void;
}
export interface WorkspacePorts {
  gitPanel?(): JSX.Element;
  exportDialog?(): JSX.Element;
  exportPage?(): JSX.Element;
  hasActiveExportProfile?(): boolean;
  needsGitInitialization?(): boolean;
  /** Copy into the resolved project directory. Undefined means that the destination was rejected. */
  importFiles?(uris: readonly string[], directory: string): Result<WorkspaceCopyResult | undefined>;
  /** Move one project entry and retarget any open session it owns. */
  moveEntry?(from: string, to: string): Result<void>;
  openProfile?(): void;
  files?(): OcNodeCollection;
  projectPackages?(): ProjectPackageCatalog;
  addProjectPackage?(): Result<void>;
  /** Read unexpanded folders for filtering without changing the saved expansion. */
  loadProjectTree?(): Result<void>;
  gitStatus?(): ReadonlyMap<string, string>;
  branch?(): string;
  session?(id: string): SessionSummary | undefined;
  expand?(key: string, expanded: boolean): Result<void>;
  openFile?(path?: string): Result<EditorTab | undefined>;
  newDocument?(name: string): EditorTab;
  saveCardAs?(tab: EditorTab, saveAs: boolean): Result<EditorTab | undefined>;
  /** Creating or renaming returns the new tree key, never an editor session. */
  fileAction?(action: WorkspaceFileAction, key: string, name?: string): Result<string | void>;
  editorCommand?(action: EditorCommand, tab: EditorTab, rev?: string): Result<boolean>;
  release?(ids: readonly string[]): Result<void>;
  issues?(): OcNodeCollection;
  navigateIssue?(key: string): void;
  inspector?(tab: EditorTab | undefined): JSX.Element;
  inspectorBottom?(tab: EditorTab | undefined): JSX.Element;
  menus?(): Partial<Record<'file' | 'edit' | 'view' | 'help', ShellMenuContribution>>;
  navigate?(space: 'collaboration' | 'export'): void;
}

export interface ShellBridge {
  openTutorial?(): Promise<void>;
  persistence?: StatePersistence;
  settings?: SettingsPorts;
  templates?: ProjectTemplateHost;
  feedback?: Pick<FeedbackDialogProps, 'onSubmit' | 'history' | 'diagnostics' | 'configured' | 'developerMode'>;
  feedbackUnreadCount?(): number;
  copyText?(text: string): void;
  workspace?: WorkspacePorts;
  editors?: EditorRegistry;
  tasks?(): readonly ShellTask[];
  materialAvailable?(): boolean;
  linuxRenderer?(): string;
  settingsChanged?(value: SettingsState): Result<void>;
  chooseFolder?(previousPath?: string): Result<string | undefined>;
  /** Read-only validation. A missing project must not cause an editor discard. */
  canOpenProject?(path: string): Result<boolean>;
  /** Prepare project metadata and any required adaptation after dirty review, before closing the active project. */
  prepareProject?(path: string): Result<boolean>;
  openProject?(path: string): Result<ProjectSummary | undefined>;
  closeProject?(): Result<void>;
  recentSnapshot?(path: string): Result<{ available: boolean; cover?: string; name?: string }>;
  reveal?(path: string): Result<void>;
  /** Resolve a drop/launch request without switching workspaces. openProject commits a switch after review. */
  openExternal?(uris: readonly string[]): Result<{ project?: ProjectSummary; tabs?: readonly EditorTab[] } | void>;
  subscribeOpen?(open: (uris: readonly string[]) => void): () => void;
  reportError?(message: string): void;
}
export interface ShellControllerOptions {
  bridge?: ShellBridge;
  store?: AppStateStore;
}
