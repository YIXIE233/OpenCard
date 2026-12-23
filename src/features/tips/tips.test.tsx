import { expect, open, test } from 'nsh/test';
import enUS from '../../locales/en-US';
import zhCN from '../../locales/zh-CN';
import { pickTipKey, tipKeys } from './tips';
import { clampTipIntervalMinutes, createTipStore } from './tipStore';
import type { TipSchedule } from './tipStore';

interface FakeTimer { callback: () => void; ms: number; cancelled: boolean }

function fakeSchedule(timers: FakeTimer[]): TipSchedule {
  return (callback, ms) => {
    const timer: FakeTimer = { callback, ms, cancelled: false };
    timers.push(timer);
    return () => { timer.cancelled = true; };
  };
}

test('registry keys have copy in both built-in languages and nothing extra', () => {
  for (const key of tipKeys) {
    expect(zhCN.tips[key]).toBeTruthy();
    expect(enUS.tips[key]).toBeTruthy();
  }
  const expected = [...tipKeys].sort();
  expect(Object.keys(zhCN.tips).sort()).toEqual(expected);
  expect(Object.keys(enUS.tips).sort()).toEqual(expected);
});

test('pickTipKey never repeats the previous tip and covers the pool', () => {
  const previous = tipKeys[0];
  const picked = new Set<string>();
  for (let step = 0; step < tipKeys.length - 1; step += 1) {
    const key = pickTipKey(previous, () => step / (tipKeys.length - 1));
    expect(tipKeys).toContain(key);
    expect(key).not.toBe(previous);
    picked.add(key);
  }
  expect(picked.size).toBe(tipKeys.length - 1);
  expect(pickTipKey(null, () => 99)).toBe(tipKeys[tipKeys.length - 1]);
});

test('store lifecycle: first tip waits a full interval, reconfigure restarts', () => {
  const timers: FakeTimer[] = [];
  const sent: string[] = [];
  const store = createTipStore({
    notify: message => sent.push(message),
    translate: key => `[${key}]`,
    random: () => 0.5,
    schedule: fakeSchedule(timers),
  });
  store.configure(false, 5);
  expect(timers).toEqual([]);
  // First tip also waits a full interval: nothing fires at start-up.
  store.configure(true, 5);
  expect(timers).toHaveLength(1);
  expect(timers[0]!.ms).toBe(5 * 60_000);
  expect(sent).toEqual([]);
  timers[0]!.callback();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatch(/^\[tips\.\w+\]$/);
  expect(store.visible()).toBe(true);
  // Re-configuring cancels the pending timer and re-arms at the new interval.
  const rearmed = timers[timers.length - 1]!;
  store.configure(true, 1);
  expect(rearmed.cancelled).toBe(true);
  expect(timers[timers.length - 1]!.ms).toBe(60_000);
  timers[timers.length - 1]!.callback();
  expect(sent).toHaveLength(2);
  expect(sent[1]).not.toBe(sent[0]);
  store.stop();
  expect(timers[timers.length - 1]!.cancelled).toBe(true);
});

test('store skips a tip whose copy is missing and still advances the pick', () => {
  let calls = 0;
  const store = createTipStore({
    random: () => 0,
    translate: () => { calls += 1; return calls === 1 ? '' : 'later'; },
  });
  expect(store.showNextTip()).toBe(false);
  expect(store.visible()).toBe(false);
  expect(store.showNextTip()).toBe(true);
  // The skipped first pick counts as previous, so the shown tip differs.
  expect(store.current()).not.toBe(tipKeys[0]);
  store.dismissTip();
  expect(store.visible()).toBe(false);
  expect(store.message()).toBe('later');
});

test('interval clamps to the settings range', () => {
  expect(clampTipIntervalMinutes(0)).toBe(1);
  expect(clampTipIntervalMinutes(121)).toBe(120);
  expect(clampTipIntervalMinutes(2.6)).toBe(3);
  expect(clampTipIntervalMinutes(Number.NaN)).toBe(5);
});

test('TipBar shows the picked tip and dismisses by button', async () => {
  const app = await open('./TipTestApp.tsx', { width: 640, height: 360 });
  expect(app.shows('tip-bar')).toBe(false);
  await app.press('Show tip');
  await app.waitFor('tip-bar-message');
  expect(app.texts('tip-bar-message')[0]).toMatch(/^\[tips\.\w+\]$/);
  expect(app.texts('sent')).toEqual(app.texts('tip-bar-message'));
  await app.press('Dismiss tip');
  expect(app.shows('tip-bar')).toBe(false);
});
