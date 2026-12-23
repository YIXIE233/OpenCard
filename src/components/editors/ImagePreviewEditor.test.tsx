import { expect, open, test } from 'nsh/test';
import {
  clampDiffSplit, clampImageScale, fitImageScale, formatImageBytes, formatImageMetadata,
  formatImageZoom, imageDisplayRect, stepImageZoom, zoomImageAtPoint,
} from './ImageViewerModel';

type ImageApp = { texts(id: string): string[]; value(id: string): string | null };
const get = (app: ImageApp, id: string) => id === 'image-zoom-label' ? app.value(id) ?? '' : app.texts(id).join('');
const waitText = (app: ImageApp & {
  waitUntil: (fn: () => boolean, opts: { timeout: number }) => Promise<void> },
  id: string, value: string) => app.waitUntil(() => get(app, id) === value, { timeout: 15000 });

test('image model fit/clamp/anchored zoom and metadata formatting', () => {
  const expected = Math.min((800 - 32) / 400, (600 - 32) / 300);
  expect(Math.abs(fitImageScale({ width: 400, height: 300 }, { width: 800, height: 600 }) - expected))
    .toBeLessThan(0.000001);
  expect(clampImageScale(100)).toBe(16);
  expect(clampImageScale(0)).toBe(0.1);
  expect(formatImageZoom(1)).toBe('100%');
  expect(formatImageZoom(2)).toBe('200%');
  const zoomed = zoomImageAtPoint(
    { scale: 1, pan: { x: 0, y: 0 } }, { x: 400, y: 300 }, 2,
    { width: 400, height: 300 }, { width: 800, height: 600 },
  );
  expect(zoomed.scale).toBe(2);
  expect(zoomed.pan.x).toBe(0);
  expect(zoomed.pan.y).toBe(0);
  const rect = imageDisplayRect({ width: 400, height: 300 }, { width: 800, height: 600 }, zoomed);
  expect(rect.x + rect.width / 2).toBe(400);
  expect(rect.y + rect.height / 2).toBe(300);
  expect(clampDiffSplit(150)).toBe(100);
  expect(clampDiffSplit(-5)).toBe(0);
  expect(formatImageBytes(12345)).toBe('12.1 KiB');
  const lines = formatImageMetadata({
    fileName: 'cat.png', naturalSize: { width: 400, height: 300 },
    format: 'PNG', sizeBytes: 12345, scale: 1.5, pixelated: true,
  });
  expect(lines.includes('400 × 300')).toBe(true);
  expect(lines.includes('Pixelated: on')).toBe(true);
});

test('image zoom follows fit on resize, anchors off-centre and stops exactly at the accumulated target', () => {
  const image = { width: 1600, height: 800 }, frame = { width: 432, height: 432 };
  const anchor = { x: 12, y: 305 }, start = { scale: 1, pan: { x: 240, y: 30 } };
  const before = imageDisplayRect(image, frame, start);
  const first = zoomImageAtPoint(start, anchor, 1.25, image, frame);
  const target = zoomImageAtPoint(first, anchor, 1.25, image, frame);
  const after = imageDisplayRect(image, frame, target);
  expect(target.scale).toBe(1.5625);
  expect((anchor.x - before.x) / before.scale).toBe((anchor.x - after.x) / after.scale);
  expect((anchor.y - before.y) / before.scale).toBe((anchor.y - after.y) / after.scale);
  let frameView = stepImageZoom(start, target);
  expect(frameView.scale).toBe(1 + 0.5625 / 4);
  for (let n = 0; frameView !== target && n < 60; n++) frameView = stepImageZoom(frameView, target);
  expect(frameView === target).toBe(true);
  expect(imageDisplayRect(image, { width: 832, height: 832 }, target).scale).toBe(2 * after.scale);
  const max = zoomImageAtPoint(start, anchor, 100, image, frame);
  expect(max.scale).toBe(16);
  expect(zoomImageAtPoint(max, anchor, 1.25, image, frame) === max).toBe(true);
  expect(zoomImageAtPoint(max, anchor, 0.001, image, frame).scale).toBe(0.1);
  expect(formatImageZoom(fitImageScale({ width: 1, height: 1 }, frame))).toBe('40000%');
  expect(formatImageZoom(fitImageScale({ width: 8000, height: 4000 }, frame))).toBe('5%');
});

test('image editor fits, presets zoom, wheels, pans and toggles metadata', async () => {
  const app = await open('./ImagePreviewTestApp.tsx', { platform: 'windows', width: 900, height: 700 });
  await app.waitFor('image-bed');
  await app.waitUntil(() => (app.layout('image-bed')?.width ?? 0) > 800, { timeout: 15000 });
  const bed = app.layout('image-bed')!;
  const expectedFit = formatImageZoom(fitImageScale(
    { width: 400, height: 300 }, { width: bed.width, height: bed.height },
  ));
  await waitText(app, 'image-zoom-label', expectedFit);
  expect(app.shows('image-dot-grid')).toBe(true);
  await app.clear('image-zoom-label');
  await app.type('image-zoom-label', '125');
  await app.submit('image-zoom-label');
  await waitText(app, 'image-zoom-label', '125%');
  await app.clear('image-zoom-label');
  await app.press('image-zoom-100');
  await waitText(app, 'image-zoom-label', '100%');
  await app.press('image-zoom-200');
  await waitText(app, 'image-zoom-label', '200%');
  await app.press('image-fit');
  await app.waitUntil(() => get(app, 'image-zoom-label') === expectedFit, { timeout: 15000 });
  const beforeWheel = get(app, 'image-zoom-label');
  await app.wheel('image-bed', { y: -240 });
  await app.waitUntil(() => get(app, 'image-zoom-label') !== beforeWheel, { timeout: 15000 });
  await app.clear('image-zoom-label');
  await app.press('image-metadata-toggle');
  await app.waitFor('image-metadata');
  expect(get(app, 'image-metadata').includes('400 × 300')).toBe(true);
  expect(get(app, 'image-metadata').includes('PNG')).toBe(true);
  await app.press('image-pixelated');
  await app.waitUntil(() => get(app, 'image-metadata').includes('Pixelated: on'), { timeout: 15000 });
  const x0 = app.layout('image-image')!.x;
  await app.drag('image-bed', { x: 80, y: 40 });
  await app.waitUntil(() => Math.abs(app.layout('image-image')!.x - x0) > 10, { timeout: 15000 });
  const saved = get(app, 'saved-view');
  const savedLabel = get(app, 'image-zoom-label');
  expect(JSON.parse(saved).pixelated).toBe(true);
  expect(savedLabel).toBe(formatImageZoom(JSON.parse(saved).scale * fitImageScale({ width: 400, height: 300 }, bed)));
  await app.press('toggle-visible');
  await app.waitUntil(() => !app.shows('image-bed'));
  await app.press('toggle-visible');
  await app.waitFor('image-bed');
  await waitText(app, 'saved-view', saved);
  await waitText(app, 'image-zoom-label', savedLabel);
  await app.press('image-fit');
  await waitText(app, 'image-zoom-label', expectedFit);
  await app.waitUntil(() => JSON.parse(get(app, 'saved-view')).scale === 1);
});

test('image diff toggles between side-by-side and slider modes', async () => {
  const app = await open('./ImageDiffTestApp.tsx', { platform: 'windows', width: 1000, height: 700 });
  await app.waitFor('image-before');
  expect(app.shows('image-after')).toBe(true);
  expect(get(app, 'image-before-label').includes('Before')).toBe(true);
  expect(get(app, 'image-after-label').includes('After')).toBe(true);
  expect(app.layout('image-after')!.width).toBe(app.layout('image-before')!.width);
  const bed = app.layout('image-bed')!;
  await waitText(app, 'image-zoom-label',
    formatImageZoom(fitImageScale({ width: 800, height: 600 }, { width: bed.width / 2, height: bed.height })));
  await app.press('image-zoom-in');
  expect(app.layout('image-after')!.width).toBe(app.layout('image-before')!.width);
  await app.press('image-diff-mode');
  await app.waitFor('image-diff-divider');
  expect(app.shows('image-after')).toBe(true);
  const x0 = app.layout('image-diff-divider')!.x;
  const slider = 'role:adjustable[Diff split]';
  await app.drag(slider, { x: app.layout(slider)!.width * 0.3, y: 0 });
  await app.waitUntil(
    () => Math.abs(app.layout('image-diff-divider')!.x - x0) > 20, { timeout: 2000 },
  );
});
