import type { CornerTuple } from './stageGeometry';
import { handleScreenPositions } from './stageGeometry';
import { snapMove } from './snapGuides';
import type { SnapLocks, SnapRect } from './snapGuides';
import { screenToWorld, pxPerMm } from './cameraMath';
import type { Camera } from './cameraMath';

export interface ResizeGesture {
  edge: string; dx: number; dy: number; symmetric: boolean; proportional: boolean;
}

// Work in the actual screen basis (including ancestor rotation). A side drag
// and a constrained corner have just one degree of freedom. For those, snap
// along the movement vector, not independently in x/y, to keep the ratio.
export function resizeGeometry(base: CornerTuple, cam: Camera, drag: ResizeGesture, targets: SnapRect[], locks: SnapLocks) {
  const { edge, symmetric, proportional } = drag;
  const start = handleScreenPositions(base)[edge];
  const pos = screenToWorld(cam, start.x, start.y), ppm = pxPerMm(cam.zoom);
  const basis = (i: number) => {
    const x = base[i].x - base[0].x, y = base[i].y - base[0].y;
    const length = Math.max(0.001, Math.hypot(x, y));
    return { x: x / length, y: y / length, length };
  };
  const u = basis(1), v = basis(3);
  const sx = edge.includes('l') ? -1 : edge.includes('r') ? 1 : 0;
  const sy = edge.includes('t') ? -1 : edge.includes('b') ? 1 : 0;
  const k = symmetric ? 2 : 1;
  const project = (dx: number, dy: number) => {
    let dw = (dx * u.x + dy * u.y) * sx * k, dh = (dx * v.x + dy * v.y) * sy * k;
    if (proportional) {
      const a = dw / u.length, b = dh / v.length;
      const ratio = Math.abs(a) > Math.abs(b) ? a : b;
      dw = u.length * ratio; dh = v.length * ratio;
    }
    dw = Math.max(0.01 * ppm - u.length, dw);
    dh = Math.max(0.01 * ppm - v.length, dh);
    return { dw, dh, x: (dw * sx * u.x + dh * sy * v.x) / k, y: (dw * sx * u.y + dh * sy * v.y) / k };
  };
  let delta = project(drag.dx, drag.dy);
  const snaps = snapMove({ ...pos, w: 0, h: 0 }, delta.x / ppm, delta.y / ppm, targets, ppm, locks);
  const x = snaps.dx * ppm, y = snaps.dy * ppm;
  const constrained = proportional || !sx || !sy;
  const axis = !sx ? v : !sy ? u : {
    x: sx * u.x * u.length + sy * v.x * v.length, y: sx * u.y * u.length + sy * v.y * v.length,
  };
  if (!constrained) delta = project(x, y);
  else {
    const canX = snaps.locks.x && Math.abs(axis.x) > 0.001;
    const canY = snaps.locks.y && Math.abs(axis.y) > 0.001;
    if (canX || canY) {
      const scale = canX && (!canY || Math.abs(axis.x) >= Math.abs(axis.y)) ? x / axis.x : y / axis.y;
      delta = project(axis.x * scale, axis.y * scale);
    }
  }
  const { dw, dh } = delta;
  const guides = snaps.guides.filter(g => g.axis === 'x' ? Math.abs(delta.x - x) < 0.001 &&
    (!constrained || Math.abs(axis.x) > 0.001) : Math.abs(delta.y - y) < 0.001 && (!constrained || Math.abs(axis.y) > 0.001));
  const corners = base.map((p, i) => {
    const a = ((i === 1 || i === 2 ? 1 : -1) + (symmetric ? 0 : sx)) * dw / 2;
    const b = ((i >= 2 ? 1 : -1) + (symmetric ? 0 : sy)) * dh / 2;
    return { x: p.x + a * u.x + b * v.x, y: p.y + a * u.y + b * v.y };
  }) as CornerTuple;
  return {
    dx: (sx ? dw * sx / k : dw) / ppm, dy: (sy ? dh * sy / k : dh) / ppm, corners, guides,
    locks: { x: guides.some(g => g.axis === 'x'), y: guides.some(g => g.axis === 'y') },
    modifiers: { symmetric, proportional },
  };
}
