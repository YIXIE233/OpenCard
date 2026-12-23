import { expect, open, test } from 'nsh/test';
import {
  applyProjectIconProperty,
  createAvailableKey,
  createAvailableProjectIconKey,
  createProjectIconPropertyProjection,
  deriveFileIcons,
  deriveSpriteIcons,
  duplicateProjectIcon,
  findProjectIconKeyConflicts,
  guessProjectIconGridCell,
  moveProjectIcons,
  parseProjectIconRegistryText,
  projectIconGridCells,
  projectIconGridCellSizes,
  projectIconKeyConflictsToIssues,
  removeProjectIcons,
  serializeProjectIconRegistry,
  toKeySlug,
} from './ProjectIconModel';
import type { ProjectIcon, ProjectIconSeries } from './ProjectIconModel';

const start = () => open('./ProjectIconTestApp.tsx',
  { platform: 'windows', width: 800, height: 640 });

const icon = (iconKey: string, extra?: Partial<ProjectIcon>): ProjectIcon => ({
  iconKey, name: iconKey, source: 'icons/' + iconKey + '.png', tint: 'original', ...extra,
});
const seriesOf = (keys: string[]): ProjectIconSeries => ({
  name: 'Set', key: 'set', icons: keys.map(key => icon(key)),
});

test('slug and available keys dedupe case-insensitively', () => {
  expect(toKeySlug('Hello World')).toBe('hello-world');
  expect(toKeySlug('Café Cat')).toBe('cafe-cat');
  expect(createAvailableKey('cat', ['cat', 'cat-2'])).toBe('cat-3');
  expect(createAvailableProjectIconKey('cat', [{ iconKey: 'CAT' }])).toBe('cat-2');
});

test('sprite grid sizes, guess and cells', () => {
  expect(projectIconGridCellSizes(128)).toEqual([4, 8, 16, 32, 64, 128]);
  expect(guessProjectIconGridCell({ width: 128, height: 64 })).toEqual({ width: 32, height: 32 });
  const cells = projectIconGridCells({ width: 128, height: 64 }, { width: 32, height: 32 });
  expect(cells.length).toBe(8);
  expect(cells[5]).toEqual({ x: 32, y: 32, w: 32, h: 32 });
  expect(projectIconGridCells({ width: 128, height: 64 }, { width: 0, height: 32 })).toEqual([]);
});

test('key conflicts cover duplicate series and icon keys', () => {
  const list: ProjectIconSeries[] = [
    { name: 'A', key: 'animals', icons: [icon('cat'), icon('cat')] },
    { name: 'B', key: 'ANIMALS', icons: [icon('dog')] },
  ];
  const conflicts = findProjectIconKeyConflicts(list);
  expect(conflicts).toEqual([
    { kind: 'series', seriesIndex: 0, key: 'animals' },
    { kind: 'series', seriesIndex: 1, key: 'ANIMALS' },
    { kind: 'icon', seriesIndex: 0, iconIndex: 0, key: 'cat' },
    { kind: 'icon', seriesIndex: 0, iconIndex: 1, key: 'cat' },
  ]);
  const issues = projectIconKeyConflictsToIssues(list, conflicts, {
    seriesLocation: name => 'series:' + name,
    iconLocation: (s, i) => s + '/' + i,
    seriesIssue: key => 'dup-series:' + key,
    iconIssue: key => 'dup-icon:' + key,
  });
  expect(issues[0]?.locationText).toBe('series:A');
  expect(issues[1]?.locationText).toBe('series:B');
  expect(issues[0]?.navigationToken.target.kind).toBe('series-key');
  expect(issues[3]?.navigationToken.target).toEqual(
    { kind: 'icon-key', seriesIndex: 0, iconIndex: 1, key: 'cat' });
});

test('duplicate, move and remove workspace operations', () => {
  const base = seriesOf(['a', 'b', 'c']);
  const duplicated = duplicateProjectIcon(base, 0);
  expect(duplicated.icons.map(i => i.iconKey)).toEqual(['a', 'a-2', 'b', 'c']);
  const moved = moveProjectIcons(base, [2], 'top');
  expect(moved?.selection).toEqual([0]);
  expect(moved?.series.icons.map(i => i.iconKey)).toEqual(['c', 'a', 'b']);
  expect(moveProjectIcons(base, [0], 'up')).toBe(null);
  expect(moveProjectIcons(base, [0], 'top')).toBe(null);
  const removed = removeProjectIcons(base, [1]);
  expect(removed?.series.icons.map(i => i.iconKey)).toEqual(['a', 'c']);
  expect(removed?.selection).toEqual([1]);
  expect(removeProjectIcons(base, [])).toBe(null);
  expect(removeProjectIcons(base, [9])).toBe(null);
});

test('registry codec forces raster tint and drops vector crop', () => {
  const doc = parseProjectIconRegistryText(JSON.stringify({ iconSeries: [{
    name: 'Animals', key: 'animals',
    icons: [
      { iconKey: 'cat', name: 'Cat', source: 'a/cat.png', tint: 'context' },
      {
        iconKey: 'dog', name: 'Dog', source: 'a/dog.svg', tint: 'original',
        crop: { x: 0, y: 0, w: 4, h: 4 },
      },
    ],
  }] }));
  expect(doc?.iconSeries?.[0]?.icons[0]?.tint).toBe('original');
  expect(doc?.iconSeries?.[0]?.icons[1]?.crop).toBe(undefined);
  expect(doc?.iconSeries?.[0]?.icons[1]?.tint).toBe('original');
  expect(parseProjectIconRegistryText('not json')).toBe(null);
  expect(parseProjectIconRegistryText(JSON.stringify({ iconSeries: [{
    name: 'A', key: 'a', icons: [{ iconKey: 'Bad Key', name: 'x', source: 'x.png', tint: 'original' }],
  }] }))).toBe(null);
  const round = parseProjectIconRegistryText(serializeProjectIconRegistry(doc ?? {}));
  expect(round?.iconSeries?.[0]?.key).toBe('animals');
});

test('property projection reports mixed tint and applies edits', () => {
  const v1: ProjectIcon = { iconKey: 'a', name: 'A', source: 'a.svg', tint: 'context' };
  const v2: ProjectIcon = { iconKey: 'b', name: 'B', source: 'b.svg', tint: 'original' };
  const projection = createProjectIconPropertyProjection([v1, v2], () => undefined);
  expect(projection?.single).toBe(false);
  const tintField = projection?.fields.find(f => f.key === 'tint');
  expect(tintField?.mixed).toBe(true);
  expect(applyProjectIconProperty(v1, 'tint', 'original').tint).toBe('original');
  expect(applyProjectIconProperty(v1, 'tint', 'bogus')).toBe(v1);
  const raster = icon('r');
  const croppedOn = applyProjectIconProperty(raster, 'cropped', true,
    { width: 64, height: 128 });
  expect(croppedOn.crop).toEqual({ x: 0, y: 0, w: 64, h: 128 });
  expect(applyProjectIconProperty(raster, 'cropped', true)).toBe(raster);
  expect(applyProjectIconProperty(croppedOn, 'cropW', 0)).toBe(croppedOn);
  expect(applyProjectIconProperty(croppedOn, 'cropW', 8).crop?.w).toBe(8);
});

test('derived file and sprite icons take names and deduped keys', () => {
  const files = deriveFileIcons(['/pics/cat.png', '/pics/Cat.png', '/pics/dog.svg'], []);
  expect(files.map(f => f.iconKey)).toEqual(['cat', 'cat-2', 'dog']);
  const sprites = deriveSpriteIcons('/pics/sheet.png', { width: 128, height: 64 },
    { width: 32, height: 32 }, []);
  expect(sprites.length).toBe(8);
  expect(sprites[0]).toEqual({
    sourcePath: '/pics/sheet.png', iconKey: 'sheet-1', name: 'sheet 1',
    crop: { x: 0, y: 0, w: 32, h: 32 },
  });
});

test('settings dialog validates the name and submits the rename', async () => {
  const app = await start();
  await app.press('Open settings');
  await app.waitFor('role:dialog[Icon set settings]');
  await app.clear('Name');
  await app.waitFor('Enter an icon set name.');
  expect(app.enabled('role:button[Save]')).toBe(false);
  await app.type('Name', 'Wildlife');
  await app.waitUntil(() => app.enabled('role:button[Save]'));
  await app.press('role:button[Save]');
  await app.waitUntil(() => app.texts('log').join('').includes('settings-submit:Wildlife'));
});

test('preview fits a cropped icon and zooms out by keyboard-accessible control', async () => {
  const app = await start();
  await app.press('role:button[Preview]');
  await app.waitUntil(() =>
    app.texts('project-icon-preview-scale')[0] === '1250%', { timeout: 10000 });
  const sheet = app.layout('project-icon-preview-sheet');
  expect(sheet?.width).toBe(800);
  expect(sheet?.height).toBe(1600);
  await app.press('role:button[Zoom out]');
  await app.waitUntil(() =>
    app.texts('project-icon-preview-scale')[0] === '1000%', { timeout: 10000 });
});

test('workspace lists icons of the set', async () => {
  const app = await start();
  await app.press('role:button[Workspace]');
  await app.waitFor('Cat');
  expect(app.shows('Dog')).toBe(true);
  expect(app.shows('Cropped cat')).toBe(true);
});

test('workbench shows series, counts and inspector properties', async () => {
  const app = await start();
  await app.press('role:button[Workbench]');
  await app.waitFor('Animals');
  expect(app.shows('Interface')).toBe(true);
  expect(app.shows('3 icons')).toBe(true);
  expect(app.layout('icon-tile-0')?.width).toBe(104);
  await app.press('Large');
  expect(app.layout('icon-tile-0')?.width).toBe(152);
  await app.press('icon-tile-1');
  await app.waitFor('dog.svg');
  await app.waitUntil(() => !!app.texts('project-icon-preview-scale')[0]?.endsWith('%'));
  await app.press('Interface');
  await app.waitUntil(() => app.shows('Home'));
});

test('registration from files submits deduped keys', async () => {
  const app = await start();
  await app.press('role:button[Register]');
  await app.press('Open registration');
  await app.waitFor('role:dialog[New Icon Set]');
  await app.press('role:button[Choose files]');
  await app.waitFor('3 icons selected');
  await app.press('registration-submit');
  await app.waitUntil(() => app.texts('log').join('').includes('cat-2'));
});

test('cancelling a picked icon batch does not submit and clears the selection on reopen', async () => {
  const app = await start();
  await app.press('role:button[Register]');
  await app.press('Open registration');
  await app.waitFor('role:dialog[New Icon Set]');
  await app.press('role:button[Choose files]');
  await app.waitFor('3 icons selected');
  await app.press('role:button[Cancel]');
  await app.waitUntil(() => !app.shows('role:dialog[New Icon Set]'));
  expect(app.texts('log').join('').includes('register:')).toBe(false);
  await app.press('Open registration');
  await app.waitFor('role:button[Choose files]');
  expect(app.shows('registration-submit')).toBe(false);
});

test('sprite registration guesses the cell and submits crops', async () => {
  const app = await start();
  await app.press('role:button[Register]');
  await app.press('Open registration');
  await app.waitFor('role:dialog[New Icon Set]');
  await app.press('role:button[Cut one image into icons]');
  await app.waitFor('8 icons selected');
  expect(app.shows('4 columns × 2 rows, 8 icons')).toBe(true);
  await app.press('registration-submit');
  await app.waitUntil(() => app.texts('log').join('').includes('sheet-1'));
});

test('file editor shows the repair surface for invalid content and recovers', async () => {
  const app = await start();
  await app.press('role:button[Editor]');
  await app.waitFor('Animals');
  await app.waitUntil(() => app.texts('log').join('').includes('can-save:true'));
  await app.press('Broken content');
  await app.waitFor('The project icon file is invalid');
  await app.press('Valid content');
  await app.waitUntil(() => app.shows('Animals')
    && app.texts('log').join('').includes('can-save:true'));
});
