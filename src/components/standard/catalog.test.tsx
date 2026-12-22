import { expect, open, test } from 'nsh/test';

test('the public catalog resolves square control sizes, async directory filtering and album selection', async () => {
  const app = await open('./CatalogTestApp.tsx', { platform: 'windows', width: 480, height: 760 });
  for (const [size, points] of [['sm', 22], ['md', 28], ['lg', 36]] as const) {
    expect(app.layout(size)?.height).toBe(points);
    expect(app.layout(size)?.width).toBe(points);
  }
  await app.waitFor('map.png');
  expect(app.shows('notes.txt')).toBe(false);
  await app.press('map.png');
  expect(app.texts('selection')).toEqual(['map.png']);
  await app.type('Search', 'cover');
  expect(app.shows('role:button[map.png]')).toBe(false);
  await app.press('cover.jpg');
  expect(app.texts('selection')).toEqual(['cover.jpg']);
  await app.press('role:option[Cover B]');
  expect(app.texts('selection')).toEqual(['Cover B']);
});
