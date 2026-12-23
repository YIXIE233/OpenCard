// Pure screen-geometry helpers for OcCardStage: OBB corners under the
// camera, resize/move/rotate drag previews, handle + rotate-knob screen
// positions, snap-guide conversion and mm-space rotation matrices.
// No signals here: the stage passes geometry + camera in, tuples out.

import { worldToScreen } from './cameraMath';
import type { Camera, WorldPoint } from './cameraMath';
import { formatGuideMm } from './snapGuides';
import type { SnapGuide } from './snapGuides';
import type { OverlayGuide, OverlayPoint } from './selectionOverlay';

export interface NodeGeometry {
  id: string;
  parentId?: string | null;
  transformCenter?: WorldPoint;
  worldMatrix?: number[];
  worldAnchor?: WorldPoint;
  obbCorners: WorldPoint[];
  rotationDeg: number;
  worldAabb: { x: number; y: number; width: number; height: number };
  localRect: { x: number; y: number; width: number; height: number };
}

export interface OverlayPreviewLike {
  resizeCorners?: CornerTuple;
  dxDip: number;
  dyDip: number;
  rotateDeltaDeg: number;
}

export type CornerTuple = [OverlayPoint, OverlayPoint, OverlayPoint, OverlayPoint];

export function normalize180(deg: number): number {
  return (((deg + 180) % 360) + 360) % 360 - 180;
}

export function centerOf(corners: readonly OverlayPoint[]): OverlayPoint {
  return {
    x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length,
    y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length,
  };
}

/** World OBB corners (mm) -> screen corners (DIP) under the camera. */
export function cornersFromGeometry(geom: NodeGeometry, cam: Camera): CornerTuple | null {
  if (geom.obbCorners.length < 4) return null;
  const pts = geom.obbCorners.slice(0, 4).map((p) => worldToScreen(cam, p.x, p.y));
  return [pts[0], pts[1], pts[2], pts[3]];
}

/** Screen positions of the 8 handles, the rotate knob and the centre. */
export function anchorInWorld(geom: NodeGeometry, parent?: NodeGeometry): WorldPoint {
  const p = geom.transformCenter;
  if (!p || (geom.parentId && !parent?.worldMatrix)) return centerOf(geom.obbCorners);
  if (!parent?.worldMatrix) return p;
  const [a, b, c, d, e, f] = parent.worldMatrix;
  return { x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f };
}

export function anchorOnScreen(geom: NodeGeometry, cam: Camera) {
  const p = geom.worldAnchor ?? anchorInWorld(geom);
  return worldToScreen(cam, p.x, p.y);
}

export function handleScreenPositions(corners: CornerTuple, anchor?: OverlayPoint): Record<string, OverlayPoint> {
  const [lt, rt, rb, lb] = corners;
  const mid = (a: OverlayPoint, b: OverlayPoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const center = anchor ?? centerOf(corners);
  const topMid = mid(lt, rt);
  const len = Math.hypot(rt.x - lt.x, rt.y - lt.y) || 1;
  const knob = {
    x: center.x + ((rt.y - lt.y) / len) * 44,
    y: center.y - ((rt.x - lt.x) / len) * 44,
  };
  return { lt, t: topMid, rt, r: mid(rt, rb), rb, b: mid(lb, rb), lb, l: mid(lt, lb), knob, center };
}

/** Resize in the rotated edge basis; the opposite edge stays fixed. */
export function previewCorners(
  base: CornerTuple,
  pv: OverlayPreviewLike | null,
  kind: string | null,
  handleName: string,
  anchor?: OverlayPoint,
): CornerTuple {
  if (!pv || !kind) return base;
  let pts = base.map((p) => ({ ...p }));
  if (kind === 'move') {
    pts = pts.map((p) => ({ x: p.x + pv.dxDip, y: p.y + pv.dyDip }));
  } else if (kind === 'rotate' && pv.rotateDeltaDeg !== 0) {
    const c = anchor ?? centerOf(pts);
    const rad = (pv.rotateDeltaDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    pts = pts.map((p) => ({
      x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin,
      y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos,
    }));
  } else if (kind === 'resize') {
    if (pv.resizeCorners) return pv.resizeCorners;
    const edge = (axis: 1 | 3, start: string, end: string, a: number[], b: number[]) => {
      if (!handleName.includes(start) && !handleName.includes(end)) return;
      const dx = base[axis].x - base[0].x, dy = base[axis].y - base[0].y;
      const length = Math.hypot(dx, dy);
      if (length < 0.001) return;
      const dot = (pv.dxDip * dx + pv.dyDip * dy) / length;
      const first = handleName.includes(start);
      const displacement = first ? Math.min(dot, length - 0.01) : Math.max(dot, 0.01 - length);
      for (const i of first ? a : b) {
        pts[i].x += displacement * dx / length;
        pts[i].y += displacement * dy / length;
      }
    };
    edge(1, 'l', 'r', [0, 3], [1, 2]);
    edge(3, 't', 'b', [0, 1], [2, 3]);
  }
  return [pts[0], pts[1], pts[2], pts[3]];
}

/** Snap guide in mm -> overlay segment in screen DIP with an mm label. */
export function guideToOverlay(guide: SnapGuide, cam: Camera): OverlayGuide {
  if (guide.axis === 'x') {
    const a = worldToScreen(cam, guide.pos, guide.from);
    const b = worldToScreen(cam, guide.pos, guide.to);
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, label: formatGuideMm(guide.pos) };
  }
  const a = worldToScreen(cam, guide.from, guide.pos);
  const b = worldToScreen(cam, guide.to, guide.pos);
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, label: formatGuideMm(guide.pos) };
}

/** Canvas-order matrix [a,b,c,d,e,f] rotating about a mm point. */
export function rotationAboutMm(cx: number, cy: number, deg: number): number[] {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [cos, sin, -sin, cos, cx - (cos * cx - sin * cy), cy - (sin * cx + cos * cy)];
}

/** Pointer angle around a centre: 0deg at top, clockwise positive. */
export function pointerAngleDeg(center: OverlayPoint, p: OverlayPoint): number {
  return (Math.atan2(p.x - center.x, -(p.y - center.y)) * 180) / Math.PI;
}
