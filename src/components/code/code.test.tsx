import { expect, open, test } from 'nsh/test';
import {
  OcMinimapScrollSync, buildMinimapRequest, formatCursor, hunkMarkerGeom,
  mapHeight, minimapGeom, normalizeMinimapLanguage, offsetForPointerY,
  pointerYForOffset, thumbHeight, toHex6,
} from './codeModel';
import type { OcCodeScrollState, OcScrollTarget } from './codeModel';

const state = (y: number): OcCodeScrollState =>
  ({ x: 0, y, viewHeight: 200, totalHeight: 2000 });

test('cursor status is 1-based', () => {
  expect(formatCursor(0, 0)).toBe('行 1，列 1');
  expect(formatCursor(4, 9)).toBe('行 5，列 10');
});

test('minimap language and theme colour normalise for the native side', () => {
  expect(normalizeMinimapLanguage('TypeScript')).toBe('ts');
  expect(normalizeMinimapLanguage('.rs')).toBe('rs');
  expect(normalizeMinimapLanguage('')).toBe('text');
  expect(toHex6('#ABC')).toBe('#aabbcc');
  expect(toHex6('#F8F9FDff')).toBe('#f8f9fd');
  expect(toHex6('rgba(45, 45, 45, 1)')).toBe('#2d2d2d');
  expect(toHex6('junk')).toBe('#000000');
});

test('request carries folds, hunks, dark flag and background', () => {
  const raw = buildMinimapRequest({
    text: 'a\nb', language: 'typescript', dark: true,
    folds: [{ startLine: 0, endLine: 1 }],
    hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 1 }],
    background: '#F8F9FD',
  });
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  expect(parsed.language).toBe('ts');
  expect(parsed.dark).toBe(true);
  expect(parsed.background).toBe('#f8f9fd');
  expect(parsed.folds).toEqual([{ startLine: 0, endLine: 1 }]);
  expect(parsed.hunks).toEqual([{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 1 }]);
});

test('thumb geometry round-trips pointer and offset', () => {
  const geom = minimapGeom(state(0));
  expect(mapHeight(2000, 200)).toBe(200);
  expect(thumbHeight(geom.mapHeight, 200, 2000)).toBe(20);
  for (const y of [0, 450, 900, 1800]) {
    const back = offsetForPointerY(pointerYForOffset(y, geom), geom);
    expect(Math.abs(back - y) < 2).toBe(true);
  }
  expect(offsetForPointerY(-50, geom)).toBe(0);
  expect(offsetForPointerY(9999, geom)).toBe(geom.limit);
});

test('hunk markers scale bounds into the track', () => {
  const marker = hunkMarkerGeom(
    { origin: { x: 0, y: 500 }, size: { width: 800, height: 100 } }, 2000, 200);
  expect(marker.top).toBe(50);
  expect(marker.height).toBe(10);
});

function fakeScheduler() {
  const timers: { run: () => void }[] = [];
  return {
    timers,
    schedule: (run: () => void) => { const t = { run }; timers.push(t); return t; },
    cancel: (handle: unknown) => {
      const i = timers.findIndex(t => t === handle);
      if (i >= 0) timers.splice(i, 1);
    },
    fire: () => { timers.splice(0).forEach(t => t.run()); },
  };
}

test('seeks coalesce to one send per frame and echoes do not bump the epoch', () => {
  const sent: number[] = [];
  const target: OcScrollTarget = { setScrollOffset: (o) => { sent.push(o.y); } };
  const fake = fakeScheduler();
  let now = 1000;
  const sync = new OcMinimapScrollSync(() => target, {
    now: () => now, schedule: fake.schedule, cancel: fake.cancel,
  });
  sync.onScroll(state(0));
  const geom = minimapGeom(state(0));
  sync.seek(pointerYForOffset(300, geom), geom);
  sync.seek(pointerYForOffset(600, geom), geom);
  sync.seek(pointerYForOffset(900, geom), geom);
  expect(sent).toEqual([]);
  expect(fake.timers.length).toBe(1);
  fake.fire();
  expect(sent.length).toBe(1);
  expect(Math.abs(sent[0] - 900) < 2).toBe(true);
  const epochAfterSend = sync.epoch;
  sync.onScroll(state(sent[0])); // echo of our own seek
  expect(sync.epoch).toBe(epochAfterSend);
  now += 100;
  sync.onScroll(state(120)); // genuine external scroll
  expect(sync.epoch).toBe(epochAfterSend + 1);
});

test('31ms delayed diff echo does not discard a newer pending seek', () => {
  const sent: number[] = [];
  const fake = fakeScheduler();
  let time = 0;
  const sync = new OcMinimapScrollSync(() => ({ setScrollOffset: o => sent.push(o.y) }), {
    now: () => time, schedule: fake.schedule, cancel: fake.cancel,
  });
  sync.onScroll(state(0));
  sync.seekTo(100);
  fake.fire();
  time = 16;
  sync.seekTo(200);
  fake.fire();
  time = 31;
  sync.seekTo(300);
  sync.onScroll(state(100));
  time = 32;
  fake.fire();
  expect(sent).toEqual([100, 200, 300]);
  sync.onScroll(state(300));
  sync.onScroll(state(200));
  expect(sync.state.y).toBe(300);
});

test('external scroll cancels a pending seek', () => {
  const sent: number[] = [];
  const target: OcScrollTarget = { setScrollOffset: (o) => { sent.push(o.y); } };
  const fake = fakeScheduler();
  const sync = new OcMinimapScrollSync(() => target, {
    now: () => 5000, schedule: fake.schedule, cancel: fake.cancel,
  });
  sync.onScroll(state(0));
  sync.seekTo(800);
  expect(fake.timers.length).toBe(1);
  sync.onScroll(state(50));
  expect(fake.timers.length).toBe(0);
  fake.fire();
  expect(sent).toEqual([]);
  sync.destroy();
});

test('code and diff editors use scoped find, replace and adaptive minimaps without status clutter', async () => {
  const app = await open('./CodeTestApp.tsx', { width: 1100, height: 820, platform: 'windows' });
  expect(app.shows('id:oc-code-editor')).toBe(true);
  expect(app.shows('id:oc-code-editor-surface')).toBe(true);
  expect(app.shows('id:oc-code-cursor')).toBe(false);
  expect(app.shows('id:oc-code-find-toggle')).toBe(false);
  expect(app.shows('id:oc-diff-view')).toBe(true);
  expect(app.shows('id:oc-code-editor-minimap')).toBe(true);
  expect(app.shows('id:oc-code-minimap-viewport')).toBe(true);
  await app.waitFor('id:oc-code-minimap-frame', { timeout: 10000 });
  expect(app.shows('id:oc-code-minimap-unavailable')).toBe(false);
  await app.keyboard.press('ctrl+f');
  await app.waitFor('id:oc-code-needle');
  expect(app.shows('id:oc-diff-needle')).toBe(false);
  expect(app.shows('id:oc-code-replacement')).toBe(false);
  await app.keyboard.press('escape');
  await app.waitUntil(() => !app.shows('id:oc-code-needle'));
  await app.keyboard.press('ctrl+h');
  await app.waitFor('id:oc-code-replacement');
  expect(app.shows('id:oc-code-replacement')).toBe(true);
  expect(app.shows('id:oc-code-replace-all')).toBe(true);
});

test('a stale callback cannot flush the next drag and early timers respect 16 ms', () => {
  const sent: number[] = [];
  const fake = fakeScheduler();
  let t = 0;
  const sync = new OcMinimapScrollSync(() => ({ setScrollOffset: (o) => sent.push(o.y) }), {
    now: () => t, schedule: fake.schedule, cancel: fake.cancel,
  });
  sync.onScroll(state(0));
  sync.seekTo(52);
  fake.fire();
  t = 4;
  sync.seekTo(333);
  const stale = fake.timers[0];
  sync.onScroll(state(80));
  sync.seekTo(420);
  stale.run();
  fake.fire();
  expect(sent).toEqual([52]);
  t = 16;
  fake.fire();
  expect(sent).toEqual([52, 420]);
});
