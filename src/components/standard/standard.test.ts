import { expect, test } from 'nsh/test';
import { buildCoverSlots, buildPattern, coverSourceKey, ROW_VARIANTS, TILES_PER_ROW } from './coverWall';
import { createGravityField, GRAVITY_BLOB_COUNT, seededRandom } from './gravity';
import { buildPhasePalette, resolveFitScale } from './phaseImage';
import { createOcTutorialStore } from './tutorial';
import { findTutorialSpace, tutorialConnector } from './tutorialLayout';
import { buildVisibleEntries, filterNodeCollection } from './ocNode';
import { createTreeKeyHandler } from './ocTreeKeys';
import { tutorialShield } from './tutorialShield';
const pool = Array.from({ length: 15 }, (_, index) => ({ key: `k${index}`, src: `src-${index}` }));

test('tutorial shield leaves the whole union of overlapping targets interactive', () => {
  const holes = [{ left: 12, top: 10, right: 45, bottom: 40 }, { left: 30, top: 20, right: 90, bottom: 60 }];
  const strips = tutorialShield(holes, 100, 100);
  const blocked = (x: number, y: number) => strips.some(s =>
    s.left <= x && x < s.left + s.width && s.top <= y && y < s.top + s.height);
  expect(blocked(20, 15)).toBe(false);
  expect(blocked(35, 25)).toBe(false);
  expect(blocked(85, 50)).toBe(false);
  expect(blocked(25, 45)).toBe(true);
  expect(blocked(95, 95)).toBe(true);
});
test('cover pattern has no 8-neighbour repeat including wrap-around', () => {
  const pattern = buildPattern(pool, 12345);
  const at = (row: number, column: number) =>
    coverSourceKey(pattern[((row % ROW_VARIANTS) + ROW_VARIANTS) % ROW_VARIANTS]![
      ((column % TILES_PER_ROW) + TILES_PER_ROW) % TILES_PER_ROW]!.src);
  for (let row = 0; row < ROW_VARIANTS; row += 1) {
    for (let column = 0; column < TILES_PER_ROW; column += 1) {
      for (const dr of [-1, 0, 1]) {
        for (const dc of [-1, 0, 1]) {
          if (!dr && !dc) continue;
          expect(at(row + dr, column + dc)).not.toBe(at(row, column));
        }
      }
    }
  }
});
test('cover slots are lattice spaced and never 4-neighbour adjacent', () => {
  const covers = Array.from({ length: 6 }, (_, index) => ({ projectKey: `p${index}`, src: `c${index}` }));
  const slots = buildCoverSlots(covers, 15, 999);
  const cells = [...slots.keys()].map((key) => {
    const match = /^tile-(\d+)-(\d+)$/.exec(key)!;
    return { row: Number(match[1]), column: Number(match[2]) };
  });
  for (const cell of cells) {
    expect(cell.row % 2).toBe(0);
    expect(cell.column % 2).toBe(0);
  }
  for (const a of cells) {
    for (const b of cells) {
      if (a === b) continue;
      expect(Math.abs(a.row - b.row) + Math.abs(a.column - b.column)).toBeGreaterThan(1);
    }
  }
});
test('gravity step is deterministic under a seeded random and stays in range', () => {
  const first = createGravityField(seededRandom(42));
  const second = createGravityField(seededRandom(42));
  const a = first.step(1 / 60);
  const b = second.step(1 / 60);
  expect(a.length).toBe(GRAVITY_BLOB_COUNT);
  expect(a).toEqual(b);
  for (const blob of a) {
    expect(Number.isFinite(blob[0])).toBe(true);
    expect(Number.isFinite(blob[1])).toBe(true);
    expect(blob[2]).toBeGreaterThanOrEqual(0);
    expect(Math.hypot(blob[0]!, blob[1]!)).toBeLessThanOrEqual(0.66);
  }
});
test('phase fit scale contains, covers and fills like the original', () => {
  expect(resolveFitScale(2, 1, 'contain')).toEqual([1, 2, 1]);
  expect(resolveFitScale(0.5, 1, 'contain')).toEqual([2, 1, 1]);
  expect(resolveFitScale(2, 1, 'cover')).toEqual([0.5, 1, 0]);
  expect(resolveFitScale(0.5, 1, 'cover')).toEqual([1, 0.5, 0]);
  expect(resolveFitScale(2, 1, 'fill')).toEqual([1, 1, 0]);
  const palette = buildPhasePalette('#000000', '#FFFFFF')!;
  expect(palette.length).toBe(256 * 3);
  expect(palette.slice(0, 3)).toEqual([0, 0, 0]);
  expect(buildPhasePalette('invalid', '#FFFFFF')).toBe(null);
});
test('tutorial layout returns a card inside the viewport and a connector path', () => {
  const space = findTutorialSpace([{ left: 400, top: 300, right: 600, bottom: 400 }], 1000, 800, 520);
  expect(space.left).toBeGreaterThanOrEqual(8);
  expect(space.right).toBeLessThanOrEqual(992);
  expect(space.top).toBeGreaterThanOrEqual(8);
  expect(space.bottom).toBeLessThanOrEqual(792);
  expect(space.right - space.left).toBeLessThanOrEqual(340);
  const path = tutorialConnector(space, { left: 400, top: 300, right: 600, bottom: 400 });
  expect(path.startsWith('M ')).toBe(true);
  expect(path).toContain(' C ');
});
test('tutorial store walks steps, rejects stale completion and exits', () => {
  const completed: string[] = [];
  const store = createOcTutorialStore({
    demo: {
      title: 'tutorial.workbench.title',
      steps: [
        { id: 'one', targets: [{ key: 'a', title: 't', desc: 'd' }], manual: true },
        { id: 'two', targets: [], manual: true },
      ],
    },
  }, (id) => completed.push(id));
  expect(store.start('missing')).toBe(false);
  expect(store.start('demo')).toBe(true);
  expect(store.start('demo')).toBe(false);
  expect(store.session()?.step.id).toBe('one');
  expect(store.completeStep('demo', 'two')).toBe(false);
  expect(store.completeStep('demo', 'one', 999)).toBe(false);
  expect(store.completeStep('demo', 'one')).toBe(true);
  expect(store.session()?.step.id).toBe('two');
  expect(store.completeStep('demo', 'two')).toBe(true);
  expect(store.session()).toBe(null);
  expect(completed).toEqual(['demo']);
  expect(store.start('demo')).toBe(true);
  store.exit();
  expect(store.session()).toBe(null);
});

test('tree filtering keeps matching branches and arrow keys wrap focus', () => {
  const data = {
    rootKeys: ['folder', 'other'],
    items: new Map([
      ['folder', { label: 'Folder', expandable: true }],
      ['match', { label: 'Target item' }],
      ['other', { label: 'Other' }],
    ]),
    children: new Map([['folder', ['match', 'other']]]),
  };
  const filtered = filterNodeCollection(data, 'target');
  expect(filtered.data.rootKeys).toEqual(['folder']);
  expect(filtered.data.children.get('folder')).toEqual(['match']);
  expect(filtered.openKeys.has('folder')).toBe(true);
  const structure = buildVisibleEntries(data, ['folder']);
  let focused = '';
  const handler = createTreeKeyHandler({
    focusable: () => structure, isDisabled: () => false,
    isExpandable: () => false, isExpanded: () => false,
    onToggle: () => undefined, onFocusEntry: key => { focused = key; },
    onBeginRename: () => undefined, onOpenMenu: () => undefined,
    onSelectActivate: () => undefined,
  });
  handler({ key: 'ArrowDown', modifiers: { control: false, platform: false, shift: false } }, 'other');
  expect(focused).toBe('folder');
});
