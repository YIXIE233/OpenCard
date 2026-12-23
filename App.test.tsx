import { expect, open, test } from 'nsh/test';

test('OpenCard starts parked, switches theme and opens the bundled tutorial', async () => {
  const app = await open('./App.tsx', { width: 1440, height: 900,
    host: { params: { temporaryWorkspace: true } } });
  await app.waitFor('id:welcome', { timeout: 10000 });
  await app.wait(2400);
  await app.waitUntil(() => !!app.count('id:idle-0-0-headless') || !!app.count('id:idle-0-0-backdrop-4-dxc-true'));
  await app.press('id:toggle-theme');
  await app.wait(1200);
  await app.press('id:welcome-tutorial');
  await app.waitFor('id:card-design-editor', { timeout: 15000 });
  expect(app.texts().join(' ')).toContain('四色数字牌');
  await app.press('id:cde-table');
  await app.waitFor('id:grid-corner');
  await app.press('id:cde-table');
  await app.press('id:cde-text');
  await app.waitFor('id:markup-editor');
  await app.press('id:rich-cancel');
  await app.press('id:cde-export');
  await app.waitFor('id:save-profile');
  await app.press('id:save-profile');
  await app.press('id:close-export');
  await app.wait(400);
  await app.press('id:open-profile');
  await app.waitFor('id:native-code');
  await app.press('id:activate:0:四色数字牌.ocdocument');
  await app.waitFor('id:card-design-editor');
  await app.press('id:open-packages');
  await app.waitFor('id:package-install', { timeout: 15000 });
  expect(app.texts().join(' ').toLowerCase()).toContain('game-icons');
  await app.press('id:activate:0:四色数字牌.ocdocument');
  await app.waitFor('id:card-design-editor');
}, 150000);
