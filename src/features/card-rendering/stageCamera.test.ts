import { expect, test } from 'nsh/test';
import {
  clampZoom, fitCamera, previewFrame, pxPerMm, resizeTableCamera, screenToWorld, stepCamera, tablePreviewInsets, tileGrid,
  tileScreenRect, wheelZoomAt,
} from './cameraMath';
import type { Camera } from './cameraMath';

function near(actual: number, expected: number): void {
  expect(Math.abs(actual - expected) < 1e-9).toBe(true);
}

test('clampZoom bounds and non-finite fallback', () => {
  expect(clampZoom(0.01)).toBe(0.1);
  expect(clampZoom(99)).toBe(20);
  expect(clampZoom(1.5)).toBe(1.5);
  expect(clampZoom(Number.NaN)).toBe(0.1);
  expect(clampZoom(Number.POSITIVE_INFINITY)).toBe(0.1);
});

test('wheel zoom anchors the world point under the mouse and clamps delta', () => {
  const cam: Camera = { zoom: 1.25, panX: 40, panY: -30 };
  const before = screenToWorld(cam, 320, 210);
  const zoomed = wheelZoomAt(cam, 320, 210, -120);
  const after = screenToWorld(zoomed, 320, 210);
  near(after.x, before.x);
  near(after.y, before.y);
  expect(zoomed.zoom > cam.zoom).toBe(true);
  expect(wheelZoomAt(cam, 320, 210, 100000).zoom).toBe(wheelZoomAt(cam, 320, 210, 240).zoom);
  expect(wheelZoomAt(cam, 320, 210, -100000).zoom).toBe(wheelZoomAt(cam, 320, 210, -240).zoom);
});

test('stepCamera moves 25 percent per frame and snaps exactly when settled', () => {
  const cur: Camera = { zoom: 1, panX: 0, panY: 0 };
  const target: Camera = { zoom: 2, panX: 100, panY: -50 };
  const first = stepCamera(cur, target);
  expect(first.settled).toBe(false);
  near(first.camera.zoom, 1.25);
  near(first.camera.panX, 25);
  near(first.camera.panY, -12.5);
  let cam = first.camera;
  let settled = false;
  for (let i = 0; i < 200 && !settled; i += 1) {
    const step = stepCamera(cam, target);
    cam = step.camera;
    settled = step.settled;
  }
  expect(settled).toBe(true);
  expect(cam).toEqual(target);
  expect(stepCamera(target, target).settled).toBe(true);
});

test('fitCamera centres the card and clamps zoom on huge views', () => {
  const cam = fitCamera(63, 88, 960, 640);
  const ppm = pxPerMm(cam.zoom);
  near(cam.panX + 63 * ppm, 960 - cam.panX);
  near(cam.panY + 88 * ppm, 640 - cam.panY);
  const expectedZoom = Math.min((960 - 32) / (63 * pxPerMm(1)), (640 - 32) / (88 * pxPerMm(1)));
  near(cam.zoom, expectedZoom);
  expect(fitCamera(63, 88, 100000, 100000).zoom).toBe(20);
});

test('table preview uses the editor client rect in page space and reserves the right-hand card name', () => {
  const width = 1099 + 1 / 3, height = 828;
  const origin = { x: 340 + 2 / 3, y: 72 };
  const cam = fitCamera(63, 88, width, height, 32, tablePreviewInsets(width, height, origin));
  const ppm = pxPerMm(cam.zoom);
  near(ppm * 63, 1099 / 2 - 228 - 16 - 64);
  near(origin.x + cam.panX, 1099 / 2 + 32);
  near(origin.y + cam.panY + 44 * ppm, 3 * height / 4);
  const narrow = tablePreviewInsets(480, 800, { x: 30, y: 80 });
  expect(narrow).toEqual({ left: 210, top: 320, right: 210, bottom: 80 });
  const tall = fitCamera(40, 120, 1600, 700, 32, tablePreviewInsets(1600, 700, { x: 80, y: 50 }));
  near(tall.panY + 50, 350 + 32);
  near(tall.panX + 80 + 20 * pxPerMm(tall.zoom), 800 + (800 - 244) / 2);
});

test('navigator matches the original 400 x 200 world frame and clamps the wheel to the face', () => {
  const cam = { zoom: 1 / pxPerMm(1), panX: -150, panY: -75 };
  const mini = { zoom: cam.zoom / 2, panX: 0, panY: 0 };
  const frame = previewFrame(cam, mini, { width: 100, height: 50 }, 400, 200);
  expect(frame.rect).toEqual({ left: 75, top: 37.5, width: 50, height: 25 });
  expect(frame.visible).toBe(true);
  expect(frame.anchor({ x: 100, y: 50 })).toEqual({ x: 50, y: 25 });
  const outside = frame.anchor({ x: -7, y: 130 });
  near(outside.x, -150);
  near(outside.y, 125);
  const visible = (x: number) => previewFrame({ ...cam, panX: x, panY: 0 }, mini, { width: 400, height: 200 }, 400, 200).visible;
  expect(visible(120)).toBe(false);
  expect(visible(121)).toBe(true);
});

test('resizing a table preview preserves its zoom and the world point at the client centre', () => {
  const initial = { w: 1070.33, h: 733.67 }, resized = { w: 855.67, h: 801.33 };
  const cam = { zoom: 2.25, panX: -81.75, panY: 195 };
  const changed = resizeTableCamera(cam, initial, resized);
  expect(changed.zoom).toBe(cam.zoom);
  expect(screenToWorld(changed, 428, 400.5)).toEqual(screenToWorld(cam, 535, 367));
  expect(resizeTableCamera(changed, resized, initial)).toEqual(cam);
});

test('tileGrid mirrors the Rust 512px grid incl. halo clipping and off-card pan', () => {
  const cam: Camera = { zoom: 1, panX: 0, panY: 0 };
  expect(tileGrid(63, 88, cam, 1, 960, 640)).toEqual([{ x: 0, y: 0, w: 239, h: 333 }]);
  expect(tileGrid(63, 88, { zoom: 1, panX: 5000, panY: 0 }, 1, 960, 640)).toEqual([]);
  const zoomed = tileGrid(63, 88, { zoom: 4, panX: 0, panY: 0 }, 2, 960, 640);
  expect(zoomed.length > 1).toBe(true);
  for (const tile of zoomed) {
    expect(tile.x % 512).toBe(0);
    expect(tile.y % 512).toBe(0);
    expect(tile.w <= 512).toBe(true);
    expect(tile.h <= 512).toBe(true);
  }
});

test('tileScreenRect converts physical pixels to DIP under the camera', () => {
  const cam: Camera = { zoom: 2, panX: 10, panY: 20 };
  expect(tileScreenRect({ x: 512, y: 0, w: 512, h: 256 }, cam, 2)).toEqual({
    left: 266, top: 20, width: 256, height: 128,
  });
});
