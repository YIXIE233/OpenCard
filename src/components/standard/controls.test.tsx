import { expect, open, test } from 'nsh/test';
import { resolveScaleBar } from '../../foundation/scaleBar';
import { nextSliderValueOnKey, normalizeSliderValue, sliderValueAtRatio } from './sliderModel';

const start = () => open('./ControlsTestApp.tsx', { platform: 'windows', width: 800, height: 640 });

test('scale bar chooses a 1/2/5 decade and uses the numeric face', async () => {
  const app = await start();
  expect(app.layout('scale')?.width).toBe(100);
  expect(app.layout('scale')?.height).toBe(25);
  expect(app.spanStyle('text:50 mm').fontFamily).toBe('OpenCard Numeric');
  for (const scale of [0.32, 0.8, 1, 3, 6, 50, 120, 500]) {
    const bar = resolveScaleBar(scale);
    expect(bar.width).toBeLessThanOrEqual(120);
    expect([1, 2, 5]).toContain(Math.round(bar.lengthMm / 10 ** Math.floor(Math.log10(bar.lengthMm))));
  }
});

test('select opens a list, ignores disabled options and commits a new choice', async () => {
  const app = await start();
  await app.press('role:combobox[Alpha]');
  await app.waitFor('Gamma');
  await app.press('Gamma');
  expect(app.texts('state')).toEqual(['c:5']);
  expect(app.shows('Disabled')).toBe(false);
});

test('keyboard navigation skips disabled choices and adjusts the slider with Home and End', async () => {
  const app = await open('./ControlsTestApp.tsx', { platform: 'linux', width: 800, height: 640 });
  await app.keyboard.press('tab');
  await app.keyboard.press('down');
  await app.waitFor('Gamma');
  await app.keyboard.press('down');
  await app.keyboard.press('enter');
  expect(app.texts('state')).toEqual(['c:5']);
  await app.keyboard.press('tab');
  await app.keyboard.press('end');
  expect(app.texts('state')).toEqual(['c:10']);
  await app.keyboard.press('home');
  expect(app.texts('state')).toEqual(['c:0']);
});

test('slider drag commits a normalized value and respects precision, ticks and keyboard limits', async () => {
  const app = await start();
  const slider = 'role:adjustable[Level]';
  await app.drag(slider, { x: app.layout(slider)!.width * 0.3, y: 0 });
  expect(app.texts('state')).toEqual(['a:8']);
  expect(normalizeSliderValue(0.31, 0, 1, 0.1)).toBe(0.3);
  expect(sliderValueAtRatio(0.5, [1, 10, 100], 1, 100)).toBe(10);
  expect(nextSliderValueOnKey(3, 'Home', false, 0, 10, 1)).toBe(0);
  expect(nextSliderValueOnKey(3, 'ArrowRight', true, 0, 100, 1)).toBe(13);
  expect(nextSliderValueOnKey(3, 'End', false, 0, 10, 1)).toBe(10);
});

test('tutorial shields the background only in blocking mode and Escape exits both', async () => {
  const app = await start();
  for (const key of ['locked', 'free']) {
    await app.press(key);
    await app.waitFor('oc-tutorial-card');
    expect(app.shows('oc-tutorial-blocker')).toBe(key === 'locked');
    expect(app.texts('shortcuts')).toEqual([key === 'locked' ? 'blocked' : 'enabled']);
    await app.keyboard.press('Escape');
    expect(app.shows('oc-tutorial-card')).toBe(false);
    expect(app.texts('shortcuts')).toEqual(['enabled']);
  }
});
