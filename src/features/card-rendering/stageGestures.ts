import type { GestureResponderEvent, MouseEvent } from 'nsh';
import type { Camera, WorldPoint } from './cameraMath';
import { screenToWorld } from './cameraMath';
import { anchorInWorld, cornersFromGeometry, guideToOverlay } from './stageGeometry';
import type { CornerTuple, NodeGeometry } from './stageGeometry';
import { resizeGeometry } from './resizeGeometry';
import type { SnapLocks, SnapRect } from './snapGuides';
import type { OverlayGuide } from './selectionOverlay';

export interface Preview {
  dxDip: number; dyDip: number; rotateDeltaDeg: number; guides: OverlayGuide[];
  box?: { x: number; y: number; w: number; h: number };
  resizeCorners?: CornerTuple;
}
export type DragKind = 'pan' | 'move' | 'box' | 'resize' | 'rotate';
export interface DragState {
  panned?: boolean;
  kind: DragKind; handle: string; startX: number; startY: number; camStart: Camera;
  nodeId: string; geom: NodeGeometry | null; startWorld: WorldPoint; startAngleDeg: number;
  rotateTotalDeg: number; snapDxMm: number; snapDyMm: number; locks: SnapLocks;
}

export function makeDrag(kind: DragKind, p: WorldPoint, cam: Camera, extra?: Partial<DragState>): DragState {
  return {
    kind, handle: extra?.handle ?? '', startX: p.x, startY: p.y, camStart: cam, nodeId: extra?.nodeId ?? '',
    geom: extra?.geom ?? null, startWorld: extra?.startWorld ?? screenToWorld(cam, p.x, p.y),
    startAngleDeg: extra?.startAngleDeg ?? 0, rotateTotalDeg: extra?.rotateTotalDeg ?? 0,
    snapDxMm: 0, snapDyMm: 0, locks: { x: false, y: false },
  };
}

export function readGeometry(id: string, handle: { nodeGeometry(id: string): string }) {
  if (!id) return null;
  try {
    const geom = JSON.parse(handle.nodeGeometry(id)) as NodeGeometry;
    let parent: NodeGeometry | undefined;
    try { if (geom.parentId) parent = JSON.parse(handle.nodeGeometry(geom.parentId)); }
    catch { /* Legacy snapshots may omit virtual parent nodes. */ }
    geom.worldAnchor = anchorInWorld(geom, parent);
    return geom;
  } catch { return null; }
}

export function resizeDrag(drag: DragState, e: GestureResponderEvent, targets: SnapRect[], guides: boolean) {
  const base = drag.geom && cornersFromGeometry(drag.geom, drag.camStart);
  if (!base) return null;
  const dxDip = e.locationX - drag.startX, dyDip = e.locationY - drag.startY;
  const result = resizeGeometry(base, drag.camStart, {
    edge: drag.handle, dx: dxDip, dy: dyDip, symmetric: e.modifiers.alt, proportional: e.modifiers.shift,
  }, targets, drag.locks);
  drag.locks = result.locks;
  return { ...result, preview: { dxDip, dyDip, rotateDeltaDeg: 0, resizeCorners: result.corners,
    guides: guides ? result.guides.map(g => guideToOverlay(g, drag.camStart)) : [] } };
}

// NSH exposes the middle button on mouse moves, not primary/touch responder grants.
export function middlePan(allowed: () => boolean, move: (dx: number, dy: number) => void) {
  let last: MouseEvent['position'] | undefined;
  const clear = () => { last = undefined; };
  const onMouseMove = (e: MouseEvent) => {
    // The table hit area itself follows the camera. Its local coordinates move with the drag.
    if (last && e.pressedButton === 'middle' && allowed()) move(e.pagePosition.x - last.x, e.pagePosition.y - last.y);
    last = e.pagePosition;
  };
  return { onMouseMove, onMouseLeave: clear, onMouseUp: clear, onMouseEnter: onMouseMove };
}
