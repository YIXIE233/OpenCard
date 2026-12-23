import { expect, open, test } from 'nsh/test';
import {
  findCollectionIssues, removeBlock, selectCustomBlock, upsertCollection,
  validateCollectionSettings,
} from './ProjectCustomBlockModel';

const start = () => open('./ProjectCustomBlockTestApp.tsx',
  { platform: 'windows', width: 980, height: 720 });
const DOCUMENT = { collections: [
  { key: 'ui', name: 'UI Kit', blocks: [
    { key: 'button', source: 'blocks/ui/button.ocblock' }] },
] };

test('custom block model validates keys, reports duplicates and upserts', () => {
  expect(validateCollectionSettings({ name: 'W', key: 'widgets' }, ['UI'])).toBe('');
  expect(validateCollectionSettings({ name: 'W', key: 'UI' }, ['ui'])).toBe('Invalid key');
  expect(validateCollectionSettings({ name: 'W', key: 'ui' }, ['UI'])).toBe('Key already exists');
  expect(validateCollectionSettings({ name: '', key: 'widgets' }, [])).toBe('Name is required');
  const dup = findCollectionIssues({ collections: [
    { key: 'ui', name: 'A', blocks: [] },
    { key: 'UI', name: 'B', blocks: [{ key: 'x', source: 'x.ocblock' },
      { key: 'X', source: 'y.ocblock' }] }] });
  expect(dup.map(issue => issue.kind)).toEqual(['duplicate-collection-key', 'duplicate-key']);
  const next = upsertCollection(DOCUMENT, { name: 'Widgets', key: 'widgets',
    sources: ['blocks/widgets/Card.ocblock', 'blocks/widgets/card.ocblock'] });
  expect(next.collections?.[1].blocks).toEqual([
    { key: 'card', source: 'blocks/widgets/Card.ocblock' }]);
  expect(selectCustomBlock(next, 'widgets')?.entry?.key).toBe('card');
  expect(removeBlock(next, 'widgets', 'card').collections?.[1].blocks).toEqual([]);
});

test('custom block workbench selects a block and renders its preview', async () => {
  const app = await start();
  await app.waitFor('Preview button');
  expect(app.shows('UI Kit')).toBe(true);
  expect(app.shows('Inspector button')).toBe(true);
  await app.press('role:button[panel]');
  await app.waitFor('Preview panel');
});

test('collection settings creates an empty collection and submits', async () => {
  const app = await start();
  await app.press('role:button[Add collection]');
  await app.waitFor('role:dialog[Add collection]');
  await app.press('role:button[Create empty collection]');
  await app.type('Collection name', 'Widgets');
  await app.type('Collection key', 'widgets');
  await app.press('role:button[Save]');
  await app.waitFor('text:intent:submit-collection-settings:widgets');
});
