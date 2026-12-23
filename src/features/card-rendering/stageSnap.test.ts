import { expect, test } from 'nsh/test';
import { snapMove } from './snapGuides';
import { viewportLifetime } from './viewportLifetime';

test('viewport closes once and defers disposal until queued split and composite requests have both settled', async () => {
  const log: string[] = [];
  const life = viewportLifetime({ close: () => log.push('close'), dispose: () => log.push('dispose') });
  let finish!: () => void;
  const queued = life.render(() => new Promise<void>(resolve => { finish = resolve; }));
  const failed = life.render(() => Promise.reject(new Error('cancelled'))).catch(() => log.push('rejected'));
  life.close();
  life.close();
  await failed;
  await life.render(async () => log.push('late'));
  expect(log).toEqual(['close', 'rejected']);
  finish();
  await queued;
  expect(log).toEqual(['close', 'rejected', 'dispose']);
});
import { DIP_PER_MM, fitCamera, wheelPixels } from './cameraMath';
import { resizeGeometry } from './resizeGeometry';
import { anchorInWorld, handleScreenPositions } from './stageGeometry';
import type { CornerTuple, NodeGeometry } from './stageGeometry';

test('dock insets fit the tutorial card, wheel deltas use line and page units before clamping', () => {
  const camera = fitCamera(63, 88, 1100, 828, 32, { left: 286, right: 286 });
  expect(Math.round(camera.zoom * 100)).toBe(195);
  expect(Math.round(camera.panX)).toBe(318);
  expect(wheelPixels(-2, 'lines', 740)).toBe(-32);
  expect(wheelPixels(1, 'pages', 740)).toBe(240);
  expect(wheelPixels(-2000, 'points', 740)).toBe(-240);
});

const cam = { zoom: 10 / DIP_PER_MM, panX: 0, panY: 0 };
const bounds: CornerTuple = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }];
const free = { x: false, y: false };
test('resize snaps only the grabbed edge; preview and local commit share the 8/12 DIP hysteresis', () => {
  const resize = (dx: number, locks = free) => resizeGeometry(bounds, cam,
    { edge: 'r', dx, dy: 6, symmetric: false, proportional: false }, [{ x: 12, y: 0, w: 20, h: 10 }], locks);
  const hit = resize(12);
  expect(hit.dx).toBe(2);
  expect(hit.corners[2]).toEqual({ x: 120, y: 50 });
  expect(hit.locks).toEqual({ x: true, y: false });
  expect(resize(9, hit.locks).dx).toBe(2);
  expect(resize(7, hit.locks).guides.length).toBe(0);
});

test('rotated Shift+Alt edge resize keeps centre and ratio; parent-space anchor controls the dial', () => {
  const rotated = bounds.map(p => ({ x: -p.y, y: p.x })) as CornerTuple;
  const r = resizeGeometry(rotated, cam, { edge: 'r', dx: 0, dy: 10, symmetric: true, proportional: true }, [], free);
  expect(r.corners[0]).toEqual({ x: 5, y: -10 });
  expect(r.corners[2]).toEqual({ x: -55, y: 110 });
  const anchor = anchorInWorld({ parentId: 'p', transformCenter: { x: 10, y: 20 } } as NodeGeometry,
    { worldMatrix: [0, 1, -1, 0, 30, 40] } as NodeGeometry);
  expect(anchor).toEqual({ x: 10, y: 50 });
  expect(handleScreenPositions(rotated, anchor).knob).toEqual({ x: 54, y: 50 });
});
import type { SnapRect } from './snapGuides';

// At 10 NSH layout points/mm: enter = 0.8mm, release = 1.2mm.
const PPM = 10;
const RECT: SnapRect = { x: 10, y: 10, w: 20, h: 20 };
const TARGET: SnapRect = { x: 0, y: 0, w: 40, h: 50 };

test('snap enters within 8pt and reports guide spanning the union', () => {
  const res = snapMove(RECT, 0.8, 0, [TARGET], PPM, { x: false, y: false });
  expect(res.dx).toBe(0);
  expect(res.locks.x).toBe(true);
  expect(res.guides.length).toBe(1);
  expect(res.guides[0]).toEqual({ axis: 'x', pos: 20, from: 0, to: 50 });
});

test('hysteresis: locked axis holds to 12pt release, free axis does not enter', () => {
  const held = snapMove(RECT, 1.2, 0, [TARGET], PPM, { x: true, y: false });
  expect(held.dx).toBe(0);
  expect(held.locks.x).toBe(true);
  const free = snapMove(RECT, 0.801, 0, [TARGET], PPM, { x: false, y: false });
  expect(free.dx).toBe(0.801);
  expect(free.locks.x).toBe(false);
  const released = snapMove(RECT, 1.201, 0, [TARGET], PPM, { x: true, y: false });
  expect(released.dx).toBe(1.201);
  expect(released.locks.x).toBe(false);
});

test('y-axis snap mirrors x-axis with a horizontal guide', () => {
  const rect: SnapRect = { x: 12, y: 10, w: 20, h: 20 };
  const res = snapMove(rect, 0, 14.9, [TARGET], PPM, { x: false, y: false });
  // Top edge 24.9 is one DIP from the target centre, so snap it to 25.
  expect(res.dy).toBe(15);
  expect(res.guides).toEqual([{ axis: 'y', pos: 25, from: 0, to: 40 }]);
  const miss = snapMove(rect, 0, 13, [TARGET], PPM, { x: false, y: false });
  expect(miss.dy).toBe(13);
  expect(miss.guides).toEqual([]);
  const hit = snapMove(rect, 0, 5.0, [TARGET], PPM, { x: false, y: false });
  // Moved centre y = 25 equals target centre y after correction 0: guide at 25.
  expect(hit.dy).toBe(5);
  expect(hit.guides).toContainEqual({ axis: 'y', pos: 25, from: 0, to: 40 });
});

test('no targets passes the raw delta through untouched', () => {
  const res = snapMove(RECT, 3.25, -2.5, [], PPM, { x: false, y: false });
  expect(res.dx).toBe(3.25);
  expect(res.dy).toBe(-2.5);
  expect(res.guides).toEqual([]);
  expect(res.locks).toEqual({ x: false, y: false });
});
