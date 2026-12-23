import { expect, open, test } from 'nsh/test';
import { createNotificationStore } from './notificationStore';
import type { NotificationSchedule } from './notificationStore';

interface FakeTimer { callback: () => void; ms: number; cancelled: boolean }

function fakeSchedule(timers: FakeTimer[]): NotificationSchedule {
  return (callback, ms) => {
    const timer: FakeTimer = { callback, ms, cancelled: false };
    timers.push(timer);
    return () => { timer.cancelled = true; };
  };
}

test('severity helpers keep original tones and default icons', () => {
  const reported: string[] = [];
  const store = createNotificationStore({
    autoDismissMs: 0,
    reportError: code => reported.push(code),
    meaningForCode: (code, locale) => `${locale}:${code}`,
  });
  store.notifySuccess('ok');
  store.notifyWarning('careful');
  store.notifyTip('hint');
  store.notifyError('broken');
  store.notifyAppError('UPDATE_FAILED', { detail: 1 });
  const notices = store.notices();
  expect(notices.map(n => [n.severity, n.tone, n.icon])).toEqual([
    ['success', 'success', 'mdiCheck'],
    ['warning', 'warning', 'mdiAlertOutline'],
    ['warning', 'warning', 'mdiLightbulbOnOutline'],
    ['danger', 'danger', 'mdiAlertCircleOutline'],
    ['danger', 'danger', 'mdiAlertCircleOutline'],
  ]);
  expect(notices[4]!.message).toBe('en-US:UPDATE_FAILED');
  expect(reported).toEqual(['UPDATE_FAILED']);
  expect(store.latest()?.message).toBe('en-US:UPDATE_FAILED');
  expect(store.active()).toHaveLength(5);
});

test('history limit caps retention like the original and trims on shrink', () => {
  const store = createNotificationStore({ autoDismissMs: 0, historyLimit: 3 });
  for (let i = 1; i <= 5; i++) store.notifySuccess(`m${i}`);
  expect(store.notices().map(n => n.message)).toEqual(['m3', 'm4', 'm5']);
  store.setHistoryLimit(2);
  expect(store.notices().map(n => n.message)).toEqual(['m4', 'm5']);
  store.setHistoryLimit(0);
  expect(store.historyLimit()).toBe(1);
  expect(store.notices().map(n => n.message)).toEqual(['m5']);
  store.setHistoryLimit(9999);
  expect(store.historyLimit()).toBe(512);
});

test('auto-dismiss removes from the stack but keeps history; actions run once', () => {
  const timers: FakeTimer[] = [];
  let acted = 0;
  const store = createNotificationStore({ schedule: fakeSchedule(timers) });
  const id = store.add({
    message: 'Saved', severity: 'success', autoDismissMs: 1000,
    actions: [{ id: 'undo', label: 'Undo', onPress: () => { acted += 1; } }],
  });
  expect(timers).toHaveLength(1);
  expect(timers[0]!.ms).toBe(1000);
  expect(store.runAction(id, 'missing')).toBe(false);
  expect(store.runAction(id, 'undo')).toBe(true);
  expect(acted).toBe(1);
  expect(store.active()).toEqual([]);
  expect(store.notices()).toHaveLength(1);
  expect(timers[0]!.cancelled).toBe(true);
  expect(store.dismiss(id)).toBe(false);
  // A second notice expires through its timer, staying in history.
  store.notifyError('boom');
  const boomTimer = timers[timers.length - 1]!;
  expect(boomTimer.ms).toBe(2200);
  expect(store.active().map(n => n.message)).toEqual(['boom']);
  boomTimer.callback();
  expect(store.active()).toEqual([]);
  expect(store.notices().map(n => n.message)).toEqual(['Saved', 'boom']);
  expect(store.latest()?.message).toBe('boom');
  store.clear();
  expect(store.notices()).toEqual([]);
  expect(store.latest()).toBeNull();
});

test('stack shows the toast, action runs, history keeps the row', async () => {
  const app = await open('./NotificationTestApp.tsx', { width: 800, height: 640 });
  await app.press('Fire notice');
  await app.waitFor('notification-stack');
  expect(app.shows('Saved draft')).toBe(true);
  expect(app.shows('notification-history-1')).toBe(true);
  await app.press('Undo');
  expect(app.texts('acted')).toEqual(['undo']);
  expect(app.shows('notification-stack')).toBe(false);
  expect(app.shows('Saved draft')).toBe(true);
});
