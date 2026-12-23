// True-3D rotateY face flip (FINAL_ARCHITECTURE §3.2, ported from
// useCdeFaceFlip.ts semantics): total duration is the theme duration
// (default 150ms, speed-scaled; 0 = instant when reduced/off). First half
// 0->90deg ease-in, second half -90->0deg cubic-bezier(0.1, 0.8, 0.2, 1).
// The visible-face breakpoint is the f32 just below 0.5 so no animation
// sample lands exactly between the two faces at the edge-on frame.

const buffer = new ArrayBuffer(4);
const view = new DataView(buffer);
view.setFloat32(0, 0.5);
view.setUint32(0, view.getUint32(0) - 1);
/** Largest f32 strictly below 0.5; progress below this shows the front. */
export const FLIP_BREAKPOINT: number = Math.fround(view.getFloat32(0));

export type FlipFace = 'front' | 'back';

function bezierComponent(t: number, p1: number, p2: number): number {
  const u = 1 - t;
  return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
}

/** y-for-x on a CSS cubic-bezier(x1, y1, x2, y2), solved by bisection. */
export function cubicBezierY(x: number, x1: number, y1: number, x2: number, y2: number): number {
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 48; i += 1) {
    t = (lo + hi) / 2;
    if (bezierComponent(t, x1, x2) < x) lo = t;
    else hi = t;
  }
  return bezierComponent(t, y1, y2);
}

function clamp01(p: number): number {
  if (!Number.isFinite(p)) return 0;
  return Math.min(1, Math.max(0, p));
}

/** rotateY angle (degrees) at flip progress p in [0, 1]. */
export function flipAngleDeg(p: number): number {
  const progress = clamp01(p);
  if (progress === 1) return 0;
  if (progress < 0.5) {
    // CSS ease-in = cubic-bezier(0.42, 0, 1, 1), 0 -> 90deg.
    return 90 * cubicBezierY(progress * 2, 0.42, 0, 1, 1);
  }
  // cubic-bezier(0.1, 0.8, 0.2, 1), -90 -> 0deg.
  return -90 * (1 - cubicBezierY(progress * 2 - 1, 0.1, 0.8, 0.2, 1));
}

/** Which face is showing at progress p (swap point just below 0.5). */
export function visibleFace(p: number): FlipFace {
  return Math.fround(clamp01(p)) <= FLIP_BREAKPOINT ? 'front' : 'back';
}

/** Precomputed angle samples for an NSH animated-value interpolate(). */
export function flipAngleSamples(count = 21): { input: number[]; output: number[] } {
  const steps = Math.max(2, Math.floor(count));
  const input: number[] = [];
  const output: number[] = [];
  for (let i = 0; i < steps; i += 1) {
    const at = i / (steps - 1);
    input.push(at);
    output.push(flipAngleDeg(at) + (at >= 0.5 ? 180 : 0));
  }
  return { input, output };
}

/** Theme duration in ms; 0 (reduce/off/resolved-zero) means instant swap. */
export function resolveFlipDuration(themeDurationMs: number): number {
  return Number.isFinite(themeDurationMs) && themeDurationMs > 0 ? themeDurationMs : 0;
}

/**
 * NSH transform parts for the flip: perspective = 3 * stage width (DIP),
 * then rotateY. The caller centres the stage, so no translate pair needed.
 */
export function flipTransformParts(stageWidthDip: number, angleDeg: number) {
  return [{ perspective: 3 * Math.max(0, stageWidthDip) }, { rotateY: angleDeg + 'deg' }];
}
