import { expect, open, test } from 'nsh/test';
import { switchThumb } from './OcSwitch';

test('switch stretches in the direction of travel without distorting the end caps', () => {
  expect(switchThumb(true, 0)).toEqual({ x: 0, width: 12 });
  expect(switchThumb(true, 0.45)).toEqual({ x: 0, width: 18 });
  expect(switchThumb(true, 1)).toEqual({ x: 14, width: 12 });
  expect(switchThumb(false, 0.45)).toEqual({ x: 8, width: 18 });
  expect(switchThumb(false, 1)).toEqual({ x: 0, width: 12 });
});

test('base controls expose the right semantics and update controlled values', async () => {
  const app = await open('./TestApp.tsx');
  expect(app.shows('role:checkbox[Accept]')).toBe(true);
  expect(app.shows('role:switch[Sync]')).toBe(true);
  expect(app.accessibility('mixed')?.checked).toBe('mixed');
  expect(app.enabled('role:button[Save]')).toBe(true);
  await app.press('role:checkbox[Accept]');
  expect(app.accessibility('mixed')?.checked).toBe('true');
  await app.press('role:switch[Sync]');
  await app.waitFor('checked / on');
  await app.press('role:switch[Sync]');
  await app.waitFor('checked / off');
});
