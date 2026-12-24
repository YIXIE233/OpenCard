import { expect, open, test } from 'nsh/test';

const desktop = { platform: 'windows', width: 1280, height: 800 } as const;

test('Sidebar filters survive switching between Welcome and Workbench', async () => {
  const app = await open('./ShellTestApp.tsx', desktop);
  await app.press('id:open-recent:C:/Cards');
  await app.waitFor('id:project-tree');
  await app.press('id:explorer-filter-open');
  await app.waitFor('id:explorer-filter');
  await app.type('explorer-filter', 'Three');
  await app.press('id:rail-welcome');
  await app.waitFor('id:welcome');
  await app.press('id:rail-workbench');
  await app.waitFor('id:project-tree');
  expect(app.value('explorer-filter')).toBe('Three');
  expect(app.shows('id:tree-row:C:/Cards/cards/Three.ocdocument')).toBe(true);
  expect(app.shows('id:tree-row:C:/Cards/cards/Two.ocdocument')).toBe(false);
});
