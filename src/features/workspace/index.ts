export { WorkspaceExplorer } from './WorkspaceExplorer';
export type { WorkspaceExplorerProps } from './WorkspaceExplorer';
export {
  WorkspaceExplorerController, copyEntriesIntoDirectory, copyEntryIntoDirectory,
  findAvailableEntryName, listAllDirectoryEntries,
  WORKSPACE_DEFAULT_FILE_NAME, WORKSPACE_DEFAULT_FOLDER_NAME,
} from './workspaceController';
export type {
  WorkspaceCopyResult, WorkspaceEntryInfo, WorkspaceExplorerOptions,
  WorkspaceExplorerPorts, WorkspaceInternalMovePlan, WorkspaceInternalMoveResult,
  WorkspaceMoveEntry,
} from './workspaceController';
export {
  WORKSPACE_CHILD_COUNT_CAP, WORKSPACE_DIRECTORY_PAGE_SIZE,
  WORKSPACE_ENTRY_CONFIRM_DELETE, WORKSPACE_ENTRY_DELETE, WORKSPACE_ENTRY_OPEN_EXTERNAL,
  WORKSPACE_ENTRY_RENAME, WORKSPACE_ENTRY_REVEAL, buildWorkspaceTreeData,
  defaultWorkspaceTreeLabels, formatWorkspaceChildCountBadge, sortWorkspaceDirectoryEntries,
  workspaceEntryName,
} from './workspaceTree';
export type {
  WorkspaceDirectoryBatch, WorkspaceDirectoryEntry, WorkspaceTreeBuildInput,
  WorkspaceTreeBuildResult, WorkspaceTreeEntryView, WorkspaceTreeLabels,
} from './workspaceTree';
export {
  resolveEditorType, resolveWorkspaceEntryIcon, resolveWorkspaceFileType,
  resolveWorkspaceFileTypeById, unsupportedFileType, workspaceFileTypes,
} from './editorResolver';
export type {
  WorkspaceEditorId, WorkspaceEditorResolution, WorkspaceEntryIconPresentation,
  WorkspaceFileTypeDefinition,
} from './editorResolver';
export {
  EXTERNAL_OPEN_EXTENSIONS, PROJECT_INTERNAL_JSON_NAMES, classifyExternalOpenPath,
  collectSupportedExternalOpenPaths, filterSupportedExternalOpenPaths,
  isSupportedExternalOpenPath, routeExternalOpenPaths,
} from './externalOpen';
export type { ExternalOpenRoute, ExternalOpenRouteKind } from './externalOpen';
export {
  PROJECT_INTERNAL_DIRECTORY_NAME, PROJECT_PACKAGE_DIRECTORY, compareNaturalNames,
  getPathBasename, getPathDirectory, getPathExtension, globMatches, isAbsoluteWorkspacePath,
  isDotPath, isManagedWorkspacePath, isProjectIndexSkippedPath, isProjectInternalRelativePath, isSameOrDescendantIdentity,
  isValidEntryName, isWindowsLikePath, joinWorkspacePath, normalizeWorkspacePath, pathIdentity,
  relativeWorkspacePath, resolveDotSegments, resolveWorkspacePath, splitEntryName,
} from './workspacePaths';
