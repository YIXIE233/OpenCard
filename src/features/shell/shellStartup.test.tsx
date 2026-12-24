import { expect, open, test } from 'nsh/test';

const desktop = { platform: 'windows', width: 1280, height: 800 } as const;

test('startup reopens the last project and restores its last active editor', async () => {
  const app = await open('./ShellTestApp.tsx', {
    ...desktop, host: { params: { reopenLastProject: true } },
  });
  await app.waitFor('id:workbench');
  expect(app.texts('id:active:0')).toEqual(['Two']);
  expect(app.shows('id:welcome')).toBe(false);
});

test('startup keeps Welcome available when the remembered project is no longer openable', async () => {
  const app = await open('./ShellTestApp.tsx', {
    ...desktop, host: { params: { reopenLastProject: 'C:/missing' } },
  });
  await app.waitFor('id:welcome');
  expect(app.shows('id:workbench')).toBe(false);
  expect(app.shows('id:welcome-new')).toBe(true);
});

test('startup activation failure returns to Welcome without consuming the remembered project', async () => {
  const app = await open('./ShellTestApp.tsx', {
    ...desktop, host: { params: { reopenLastProject: true, failProjectActivation: true } },
  });
  await app.waitFor('id:welcome');
  expect(app.shows('id:workbench')).toBe(false);
  expect(app.shows('id:welcome-new')).toBe(true);
});
