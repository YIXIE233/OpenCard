import { expect, open, test } from 'nsh/test';
import { CONTINUOUS_COLOR_TOKENS, HALFWAY_SNAP_COLOR_TOKENS, resolveOcThemeTokens } from '../foundation/theme';
import { DEFAULT_OC_THEME } from '../foundation/themes';
import { animatedKeys, colorTrack, PRE_HALF, resolveColor, sampleTrack, themeTracks } from './colors';
import { OcMotion } from './OcMotion';

test('mounted theme exposes the backdrop veil, speed table and immediate reduced-motion endpoints', async () => {
  const app = await open('./ClockTestApp.tsx', { platform: 'windows', clock: {} });
  expect(app.viewStyle('veil')?.backgroundColor?.toLowerCase()).toBe('#1e1e1ebf');
  for (const [speed, ms] of [['0.5x', '2400'], ['1x', '1200'], ['2x', '600'], ['off', '0']] as const) {
    await app.press(speed);
    expect(app.texts('duration')).toEqual([ms]);
  }
  await app.press('toggle');
  expect(app.viewStyle('veil')?.backgroundColor?.toLowerCase()).toBe('#f5f6fbbf');
  await app.press('1x');
  await app.press('toggle');
  await app.wait(300);
  await app.press('toggle');
  await app.wait(120);
  await app.press('reduce');
  expect(app.texts('duration')).toEqual(['0']);
  expect(app.viewStyle('veil')?.backgroundColor?.toLowerCase()).toBe('#f5f6fbbf');
});

test('theme clock keeps 34 continuous and 33 adjacent-f32 snap tracks', () => {
  expect(Object.keys(OcMotion.specs)).toHaveLength(13);
  expect(CONTINUOUS_COLOR_TOKENS).toHaveLength(34);
  expect(HALFWAY_SNAP_COLOR_TOKENS).toHaveLength(33);
  expect(Math.fround(PRE_HALF)).toBeLessThan(0.5);
  expect(Math.fround(Math.fround(PRE_HALF) + 2 ** -24)).toBe(0.5);
  const old = resolveOcThemeTokens('dark');
  const next = resolveOcThemeTokens('light');
  expect(Object.keys(next)).toHaveLength(186);
  const tracks = themeTracks(next, key => resolveColor(old, key));
  const reverse = themeTracks(old, key => sampleTrack(tracks[key], 0.376));
  for (const key of animatedKeys) {
    expect(sampleTrack(reverse[key], 0)).toBe(sampleTrack(tracks[key], 0.376));
    expect(sampleTrack(reverse[key], 1)).toBe(resolveColor(old, key));
  }
  for (const key of HALFWAY_SNAP_COLOR_TOKENS) {
    expect(sampleTrack(tracks[key], PRE_HALF)).toBe(resolveColor(old, key));
    expect(sampleTrack(tracks[key], 599 / 1200)).toBe(resolveColor(old, key));
    expect(sampleTrack(tracks[key], 600 / 1200)).toBe(resolveColor(next, key));
    expect(sampleTrack(tracks[key], 0.5)).toBe(resolveColor(next, key));
  }
  const snapKey = HALFWAY_SNAP_COLOR_TOKENS[0]!;
  const snap = colorTrack(resolveColor(old, snapKey), resolveColor(next, snapKey), true);
  expect(sampleTrack(snap, PRE_HALF)).toBe(snap.outputRange[1]);
  expect(sampleTrack(snap, 0.5)).toBe(snap.outputRange[2]);
  expect(snap.inputRange).toEqual([0, PRE_HALF, 0.5, 1]);
});

test('continuous theme tracks are pre-baked to 48 eased segments with exact endpoints', () => {
  const old = resolveOcThemeTokens(DEFAULT_OC_THEME);
  const next = resolveOcThemeTokens(DEFAULT_OC_THEME === 'dark' ? 'light' : 'dark');
  const key = CONTINUOUS_COLOR_TOKENS[0]!;
  const track = colorTrack(resolveColor(old, key), resolveColor(next, key), false);
  expect(track.inputRange).toHaveLength(49);
  expect(track.outputRange[0]).toBe(resolveColor(old, key));
  expect(track.outputRange[48]).toBe(resolveColor(next, key));
  expect(sampleTrack(track, 0)).toBe(track.outputRange[0]);
  expect(sampleTrack(track, 1)).toBe(track.outputRange[48]);
});
