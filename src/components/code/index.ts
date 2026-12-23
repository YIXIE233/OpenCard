export { OcCodeEditor } from './OcCodeEditor';
export type { OcCodeEditorProps } from './OcCodeEditor';
export { OcDiffEditor } from './OcDiffEditor';
export type { OcDiffEditorProps } from './OcDiffEditor';
export { OcCodeMinimap } from './OcCodeMinimap';
export type { OcCodeMinimapProps } from './OcCodeMinimap';
export {
  OcMinimapScrollSync, buildMinimapRequest, clamp01, formatCursor, hunkMarkerGeom,
  mapHeight, minimapGeom, normalizeMinimapLanguage, offsetForPointerY, pointerYForOffset,
  resolveValue, scrollLimit, thumbHeight, thumbTop, toHex6,
} from './codeModel';
export type {
  BoundsLike, OcCodeFold, OcCodeHunk, OcCodeHunkBounds, OcCodeScrollState,
  OcMinimapGeom, OcMinimapRequest, OcMinimapScheduler, OcScrollTarget, OcValue,
} from './codeModel';
