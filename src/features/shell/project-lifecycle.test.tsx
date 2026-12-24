import { expect, open, test } from 'nsh/test';

const desktop = { platform: 'windows', width: 1280, height: 800 } as const;

test('Explorer trash: cancelling the multi-selection review preserves the dirty editor and both selected rows', async () => {
  const app = await open('./ShellTestApp.tsx', { ...desktop, host: { params: { projectAtStart: true } } });
  const row = (name: string) => 'id:tree-row:C:/Cards/cards/' + name + '.ocdocument >> role:treeitem';
  await app.waitFor(row('Two'));
  await app.keyboard.down('Control');
  await app.press(row('Three'));
  await app.keyboard.up('Control');
  const request = async () => {
    await app.rightClick(row('Three'));
    await app.chooseMenuItem('Move to Trash > Move 2 selected entries to Trash');
    await app.waitFor('id:review-changes');
  };
  await request();
  await app.press('id:cancel-close');
  expect(app.shows('id:dirty:0:Two')).toBe(true);
  expect(app.accessibility(row('Two'))?.selected).toBe(true);
  expect(app.accessibility(row('Three'))?.selected).toBe(true);
  await request();
  await app.press('id:discard:Two');
  await app.waitFor('id:opened:One');
  expect(app.count('id:opened:Two')).toBe(0);
  expect(app.shows('id:review-changes')).toBe(false);
});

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
