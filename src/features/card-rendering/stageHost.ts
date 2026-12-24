import { context } from 'nsh';
import type { JSX, ViewStyle } from 'nsh';
import type { OpenCardNative } from 'opencard-native';
import type { Camera, ViewportInsets } from './cameraMath';
import type { OcStageScaleBarInsets } from './OcScaleBar';
import type { NodeGeometry } from './stageGeometry';

export interface StageControls {
  resetView(): void;
  setCamera(camera: Camera): void;
  zoomBy(factor: number): void;
  zoomByWheelAt(x: number, y: number, delta: number): void;
  nudge(dx: number, dy: number): void;
}

// A slot can mount the native stage without forwarding view-only state via
// the document bridge. Each preview gets its own scope, never a global camera.
export interface StageHost {
  role: 'designer' | 'preview' | 'export' | 'table' | 'comparison' | 'board';
  insets?: () => OcStageScaleBarInsets;
  register?: (api: StageControls | null) => void;
  camera?: (cam: Camera) => void;
  entryCamera?: () => Camera | null;
  hitBoard?: (x: number, y: number) => string | null;
  selection?: (geom: NodeGeometry) => JSX.Element;
  positionOnMove?: () => boolean;
  sizeOnResize?: () => boolean;
  readonly?: () => boolean;
}

export const useStageHost = context<StageHost | undefined>(undefined);

export type OcCardStageValue<T> = T | (() => T);
export function readValue<T>(value: OcCardStageValue<T> | undefined, fallback: T): T {
  if (typeof value === 'function') return (value as () => T)();
  return value === undefined ? fallback : value;
}
export interface OcCardStageProps {
  testID?: string; projectRoot: OcCardStageValue<string>;
  documentPath?: OcCardStageValue<string>; boardPath?: OcCardStageValue<string>;
  face?: OcCardStageValue<'front' | 'back'>; instanceId?: OcCardStageValue<string>;
  scope?: OcCardStageValue<string>; selectedIds?: OcCardStageValue<string[]>;
  workspace?: ReturnType<typeof OpenCardNative.createWorkspace>; sessionId?: OcCardStageValue<string>;
  revision?: OcCardStageValue<number | string>; panTool?: OcCardStageValue<boolean>;
  zoom?: number; fitRequest?: number; snapping?: boolean; guides?: boolean;
  interactiveViewport?: boolean; readOnlyDocument?: boolean;
  viewportInsets?: ViewportInsets;
  hitBoard?: (xMm: number, yMm: number) => string | null;
  cardSizeMm?: { width: number; height: number }; interactive?: OcCardStageValue<boolean>;
  style?: ViewStyle; onBlockClick?: (id: string) => void; onBlankClick?: () => void;
  onSelectionChange?: (ids: string[]) => void;
  onMoveSelection?: (id: string, dxMm: number, dyMm: number) => void;
  onResizeSelection?: (id: string, handle: string, dxMm: number, dyMm: number,
    modifiers?: { symmetric: boolean; proportional: boolean }) => void;
  onRotateSelection?: (id: string, deltaDeg: number) => void; onCameraChange?: (cam: Camera) => void;
}
