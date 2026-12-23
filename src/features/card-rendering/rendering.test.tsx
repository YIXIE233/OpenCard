import { expect, open, test } from 'nsh/test';
import { byteLength, selectedMarkup } from './richTransactions';

const start = () => open('./RenderingTestApp.tsx', { width: 1100, height: 720, platform: 'windows' });

test('editing a real-size block keeps its inspector and stages source changes until Save', async () => {
  const app = await open('./RenderingTestApp.tsx', { width: 1600, height: 780, platform: 'windows' });
  await app.press('edit-block');
  await app.waitFor('rich-properties');
  const height = app.layout('rich-scroll')!.height;
  await app.press('richtext-mode-source');
  expect(app.shows('rich-properties')).toBe(false);
  await app.clear('richtext-source');
  await app.type('richtext-source', 'ABC');
  await app.press('richtext-mode-rich');
  await app.waitFor('rich-properties');
  expect(app.layout('rich-scroll')!.height).toBe(height);
  expect(app.texts('edited-source')).toEqual(['base']);
  await app.press('rich-apply');
  expect(app.texts('edited-source')).toEqual(['ABC']);
});

test('rich text shortcut transactions use UTF-8 selection ranges and native undo', async () => {
  const app = await start();
  const source = '字🎨AB';
  expect(byteLength(source)).toBe(9);
  expect(selectedMarkup({ source, selection: { start: 3, end: 8, valid: true } })).toBe('🎨A');
  await app.waitFor('richtext-sink');
  await app.type('richtext-sink', 'X');
  await app.keyboard.press('mod+a');
  await app.keyboard.press('mod+b');
  expect(app.texts('edited-source')[0]).toContain('bold');
  await app.keyboard.press('mod+z');
  expect(app.texts('edited-source')).toEqual(['Xbase']);
  await app.keyboard.press('mod+shift+z');
  expect(app.texts('edited-source')[0]).toContain('bold');
});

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
