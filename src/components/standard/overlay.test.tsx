import { expect, open, test } from 'nsh/test';

const start = () => open('./OverlayTestApp.tsx', { platform: 'linux', width: 600, height: 360 });

test('a toolbar refits after resize and its more menu dispatches the original key', async () => {
  const app = await start();
  await app.waitFor('role:button[More]');
  expect(app.shows('role:button[Item A]')).toBe(true);
  expect(app.shows('role:button[Item D]')).toBe(false);
  await app.press('role:button[More]');
  await app.waitFor('role:menuitem[Item D]');
  await app.press('role:menuitem[Item D]');
  expect(app.texts('selection')).toEqual(['D']);
  await app.press('Resize');
  await app.waitFor('role:button[Item D]');
  expect(app.shows('role:button[More]')).toBe(false);
  await app.keyboard.press('tab');
  await app.keyboard.press('left');
  await app.keyboard.press('space');
  expect(app.texts('selection')).toEqual(['D']);
  await app.press('Resize');
  await app.waitFor('role:button[More]');
});

test('a managed native anchor reopens after cancel and focus tips dismiss with Escape', async () => {
  const app = await start();
  for (let i = 0; i < 2; ++i) {
    await app.press('Popover');
    await app.waitFor('Managed content');
    await app.keyboard.press('Escape');
    expect(app.shows('Managed content')).toBe(false);
  }
  await app.press('Focus tip');
  await app.waitFor('Tip content');
  await app.keyboard.press('Escape');
  expect(app.shows('Tip content')).toBe(false);
});
