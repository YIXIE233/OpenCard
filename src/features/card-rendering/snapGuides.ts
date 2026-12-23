// Snap guides for block drag (FINAL_ARCHITECTURE §3.2): 8pt enter /
// 12pt release hysteresis on both axes, against sibling/card edge targets.
// Rects and guides are WORLD millimetres; the stage converts to screen.
// Thresholds arrive in DIP per mm via pxPerMm so zoom changes feel constant.

export interface SnapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type GuideAxis = 'x' | 'y';

/** A guide line in mm. Axis 'x' draws a vertical line at x=pos spanning
 * y from..to; axis 'y' draws a horizontal line at y=pos spanning x from..to. */
export interface SnapGuide {
  axis: GuideAxis;
  pos: number;
  from: number;
  to: number;
}

export interface SnapLocks {
  x: boolean;
  y: boolean;
}

export interface SnapMoveResult {
  dx: number;
  dy: number;
  guides: SnapGuide[];
  locks: SnapLocks;
}

export const SNAP_ENTER_PT = 8;
export const SNAP_RELEASE_PT = 12;

function edgesX(r: SnapRect): number[] {
  return [r.x, r.x + r.w / 2, r.x + r.w];
}

function edgesY(r: SnapRect): number[] {
  return [r.y, r.y + r.h / 2, r.y + r.h];
}

interface AxisHit {
  delta: number;
  correction: number;
  guidePos: number;
  target: SnapRect;
}

function bestAxisHit(
  rectEdges: number[],
  drag: number,
  targets: SnapRect[],
  targetEdges: (r: SnapRect) => number[],
  thresholdMm: number,
): AxisHit | null {
  let best: AxisHit | null = null;
  for (const target of targets) {
    for (const targetEdge of targetEdges(target)) {
      for (const rectEdge of rectEdges) {
        // Compute the final displacement directly from the original edge.
        // Adding a correction to the moved edge leaves sub-ulp phantom edits.
        const delta = targetEdge - rectEdge;
        const correction = delta - drag;
        if (Math.abs(correction) > thresholdMm) continue;
        if (!best || Math.abs(correction) < Math.abs(best.correction)) {
          best = { delta, correction, guidePos: targetEdge, target };
        }
      }
    }
  }
  return best;
}

/**
 * Adjust a drag delta (dx, dy in mm) so rect edges snap to target edges.
 * A locked axis uses the wider release threshold (hysteresis) and only
 * unlocks when the raw delta moves beyond it. Guides span the union of
 * the adjusted rect and the guide target rect along the guide axis.
 */
export function snapMove(
  rect: SnapRect,
  dx: number,
  dy: number,
  targets: SnapRect[],
  pxPerMmValue: number,
  locks: SnapLocks,
): SnapMoveResult {
  const safePpm = pxPerMmValue > 0 ? pxPerMmValue : 1;
  // NSH layout points are DIPs, not 1/72 inch print points.
  const enterMm = SNAP_ENTER_PT / safePpm;
  const releaseMm = SNAP_RELEASE_PT / safePpm;
  const guides: SnapGuide[] = [];
  const hitX = bestAxisHit(edgesX(rect), dx, targets, edgesX, locks.x ? releaseMm : enterMm);
  const hitY = bestAxisHit(edgesY(rect), dy, targets, edgesY, locks.y ? releaseMm : enterMm);
  const outDx = hitX?.delta ?? dx;
  const outDy = hitY?.delta ?? dy;
  if (hitX) {
    const top = Math.min(rect.y + outDy, hitX.target.y);
    const bottom = Math.max(rect.y + outDy + rect.h, hitX.target.y + hitX.target.h);
    guides.push({ axis: 'x', pos: hitX.guidePos, from: top, to: bottom });
  }

  if (hitY) {
    const adjustedX = rect.x + outDx;
    const left = Math.min(adjustedX, hitY.target.x);
    const right = Math.max(adjustedX + rect.w, hitY.target.x + hitY.target.w);
    guides.push({ axis: 'y', pos: hitY.guidePos, from: left, to: right });
  }

  return { dx: outDx, dy: outDy, guides, locks: { x: !!hitX, y: !!hitY } };
}

/** One-decimal mm label for a guide position (matches the Vue stage). */
export function formatGuideMm(pos: number): string {
  return (Math.round(pos * 10) / 10) + 'mm';
}
