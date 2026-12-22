import type { TutorialRect } from './tutorialLayout';

// Split at each vertical edge, then complement the union of active intervals
// in each band. Separate per-target shields would block each other's holes.
export function tutorialShield(holes: readonly TutorialRect[], width: number, height: number) {
  const strips: { left: number; top: number; width: number; height: number }[] = [];
  const edges = holes.flatMap(h => [h.top, h.bottom]).filter(y => y > 0 && y < height);
  const ys = [...new Set([0, height, ...edges])].sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) {
    const top = ys[i - 1]!;
    const bottom = ys[i]!;
    const active = holes.filter(h => h.bottom > top && h.top < bottom).sort((a, b) => a.left - b.left);
    let left = 0;
    const push = (right: number) => {
      if (right > left) strips.push({ left, top, width: right - left, height: bottom - top });
    };
    for (const hole of active) {
      push(Math.min(width, hole.left));
      left = Math.max(left, hole.right);
    }
    push(width);
  }
  return strips;
}

export function packHoles(holes: readonly TutorialRect[]) {
  return Array.from({ length: 64 }, (_, i) => {
    const rect = holes[i];
    return rect ? [rect.left, rect.top, rect.right, rect.bottom] : [0, 0, 0, 0];
  });
}
