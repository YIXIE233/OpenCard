import { expect, test } from 'nsh/test';
import { snapMove } from './snapGuides';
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
