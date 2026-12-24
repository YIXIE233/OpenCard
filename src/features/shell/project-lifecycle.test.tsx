import { expect, open, test } from 'nsh/test';

const desktop = { platform: 'windows', width: 1280, height: 800 } as const;

test('new project guards dirty editors, preserves cancel, and returns to its origin', async () => {
  const app = await open('./ShellTestApp.tsx', {
    ...desktop, host: { params: { projectAtStart: true } },
  });
  await app.press('id:rail-welcome');
  await app.waitFor('id:welcome');
  await app.press('id:welcome-new');
  await app.waitFor('id:review-changes');
  await app.press('id:cancel-close');
  expect(app.shows('id:welcome')).toBe(true);
  expect(app.shows('id:review-changes')).toBe(false);
  await app.press('id:rail-workbench');
  await app.waitFor('id:workbench');
  expect(app.shows('id:dirty:0:Two')).toBe(true);
  await app.press('id:rail-welcome');
  await app.waitFor('id:welcome');
  await app.press('id:welcome-new');
  await app.waitFor('id:review-changes');
  await app.press('id:discard:Two');
  await app.waitFor('id:create-project-page');
  expect(app.shows('id:review-changes')).toBe(false);
  expect(app.shows('id:dirty:0:Two')).toBe(false);
  await app.press('id:new-project-cancel');
  await app.waitFor('id:welcome');
});

test('new project without an active project opens the creation route directly', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  await app.press('id:welcome-new');
  await app.waitFor('id:create-project-page');
  expect(app.shows('id:review-changes')).toBe(false);
});
