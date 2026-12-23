import { expect, open, test } from 'nsh/test';

const start = () => open('./RenderingTestApp.tsx', { width: 1100, height: 720, platform: 'windows' });

test('tutorial card rasterizes and flips without losing the native surface', async () => {
  const app = await start();
  await app.waitFor('id:painted-front', { timeout: 10000 });
  expect(app.shows('id:oc-card-stage-unavailable')).toBe(false);
  await app.press('id:test-flip');
  await app.waitFor('id:painted-back', { timeout: 10000 });
  expect(app.shows('id:stage-incoming')).toBe(false);
  expect(app.shows('id:oc-card-stage-unavailable')).toBe(false);
});

test('IME cancellation, caret anchoring and rich/source roundtrip', async () => {
  const app = await start();
  const sink = 'id:richtext-sink';
  await app.waitFor(sink);
  await app.compose(sink, 'pin');
  await app.compose(sink, '');
  expect(app.texts('id:edited-source')[0]).toBe('base');
  await app.type(sink, 'Q');
  expect(app.texts('id:edited-source')[0]).toBe('Qbase');
  const caret = app.layout('id:richtext-caret')!, input = app.layout(sink)!;
  expect(input.width <= 1.1 && Math.abs(caret.x - input.x) < 1 && Math.abs(caret.y - input.y) < 1).toBe(true);
  await app.press('id:richtext-mode-source');
  await app.waitFor('id:richtext-source');
  await app.press('id:richtext-mode-rich');
  await app.waitFor(sink);
  expect(app.texts('id:edited-source')[0]).toBe('Qbase');
});
