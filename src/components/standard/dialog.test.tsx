import { expect, open, test } from 'nsh/test';

test('dialog enters the overlay scope and Escape closes it', async () => {
  const app = await open('./DialogTestApp.tsx', { platform: 'windows', width: 800, height: 600 });
  await app.press('Open preferences');
  await app.waitFor('role:dialog[Preferences]');
  expect(app.shows('Dialog body')).toBe(true);
  expect(app.shows('Close focused')).toBe(true);
  await app.keyboard.press('escape');
  await app.waitFor('Open preferences');
  expect(app.shows('role:dialog[Preferences]')).toBe(false);
});
