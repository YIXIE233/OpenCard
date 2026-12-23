import { expect, open, test } from 'nsh/test';
import { applyOcstateIntent } from './ocstateIntents';
import { ocstateFixture } from './ocstateFixture';
import { buildOcstateProjection, hitTestOcstateScene } from './ocstateScene';

const parseDoc = (app: Awaited<ReturnType<typeof open>>): ReturnType<typeof ocstateFixture> =>
  JSON.parse(app.texts('ocstate-doc')[0] ?? '{}') as ReturnType<typeof ocstateFixture>;

test('set-rotation writes the field and 0 deletes it again', () => {
  const start = ocstateFixture();
  const rotated = applyOcstateIntent(start, { type: 'set-rotation', entityId: 'alpha', degrees: 15 });
  expect(rotated.ok).toBe(true);
  if (!rotated.ok) return;
  expect(rotated.document.entities.alpha?.rotation).toBe(15);
  const cleared = applyOcstateIntent(rotated.document, {
    type: 'set-rotation', entityId: 'alpha', degrees: 0,
  });
  expect(cleared.ok).toBe(true);
  if (!cleared.ok) return;
  expect('rotation' in (cleared.document.entities.alpha ?? {})).toBe(false);
  const invalid = applyOcstateIntent(start, {
    type: 'set-rotation', entityId: 'alpha', degrees: Number.NaN,
  });
  expect(invalid).toMatchObject({ ok: false, code: 'rotation-invalid' });
});

test('set-face accepts known faces and rejects unknown ones', () => {
  const start = ocstateFixture();
  const ok = applyOcstateIntent(start, { type: 'set-face', entityId: 'alpha', face: 'back' });
  expect(ok.ok).toBe(true);
  if (ok.ok) expect(ok.document.entities.alpha?.face).toBe('back');
  const bad = applyOcstateIntent(start, { type: 'set-face', entityId: 'alpha', face: 'sideways' });
  expect(bad).toMatchObject({ ok: false, code: 'face-unknown' });
});

test('move-entity relocates exclusively and guards root, cycle and duplicates', () => {
  const start = ocstateFixture();
  const moved = applyOcstateIntent(start, {
    type: 'move-entity', entityId: 'gamma', toOwnerId: 'table', slot: 'deck',
  });
  expect(moved.ok).toBe(true);
  if (moved.ok) {
    expect(moved.document.entities.table?.slots?.deck).toContain('gamma');
    expect(moved.document.entities.table?.slots?.hand ?? []).not.toContain('gamma');
  }
  const rootMove = applyOcstateIntent(start, {
    type: 'move-entity', entityId: 'table', toOwnerId: 'table', slot: 'deck',
  });
  expect(rootMove).toMatchObject({ ok: false, code: 'root' });
  const cycle = applyOcstateIntent(start, {
    type: 'move-entity', entityId: 'alpha', toOwnerId: 'delta', slot: 'badges',
  });
  expect(cycle).toMatchObject({ ok: false, code: 'cycle' });
  const duplicate = applyOcstateIntent(start, {
    type: 'set-slot-contents', ownerId: 'table', slot: 'deck', entityIds: ['gamma', 'gamma'],
  });
  expect(duplicate).toMatchObject({ ok: false, code: 'duplicate' });
});

test('arrange row is stored and stack deletes the key; reorder and remove work', () => {
  const start = ocstateFixture();
  const row = applyOcstateIntent(start, {
    type: 'set-slot-arrange', object: 'table', face: 'default', slot: 'deck', arrange: 'row',
  });
  expect(row.ok).toBe(true);
  if (!row.ok) return;
  expect(row.document.objects.table?.faces?.default?.layout?.deck?.arrange).toBe('row');
  const stack = applyOcstateIntent(row.document, {
    type: 'set-slot-arrange', object: 'table', face: 'default', slot: 'deck', arrange: 'stack',
  });
  expect(stack.ok).toBe(true);
  if (stack.ok) {
    expect('arrange' in (stack.document.objects.table?.faces?.default?.layout?.deck ?? {})).toBe(false);
  }
  const reordered = applyOcstateIntent(start, {
    type: 'reorder-slot-entity', ownerId: 'table', slot: 'deck', entityId: 'beta', direction: 'up',
  });
  expect(reordered.ok).toBe(true);
  if (reordered.ok) expect(reordered.document.entities.table?.slots?.deck).toEqual(['beta', 'alpha']);
  const removed = applyOcstateIntent(start, {
    type: 'remove-from-slot', ownerId: 'table', slot: 'hand', entityId: 'gamma',
  });
  expect(removed.ok).toBe(true);
  if (removed.ok) expect(removed.document.entities.table?.slots?.hand).toBeUndefined();
});

test('projection draws slots in mm and hit-tests rotated children', () => {
  const doc = ocstateFixture();
  doc.entities.alpha = { ...doc.entities.alpha, rotation: 90 };
  const projection = buildOcstateProjection(doc, { rev: '1' });
  expect(projection.root?.id).toBe('table');
  expect(projection.root?.slots.map((slot) => slot.name)).toEqual(['deck', 'hand']);
  const deck = projection.root?.slots.find((slot) => slot.name === 'deck');
  const alpha = deck?.children.find((child) => child.id === 'alpha');
  expect(alpha?.rotation).toBe(90);
  expect(alpha?.w).toBe(6);
  const centerX = (deck?.x ?? 0) + (alpha?.x ?? 0) + (alpha?.w ?? 0) / 2;
  const centerY = (deck?.y ?? 0) + (alpha?.y ?? 0) + (alpha?.h ?? 0) / 2;
  // Beta is on top in the stack. Only the rotated width of alpha protrudes past its right edge.
  expect(hitTestOcstateScene(projection.root, centerX, centerY)).toBe('beta');
  expect(hitTestOcstateScene(projection.root, centerX + 4, centerY)).toBe('alpha');
  expect(projection.entities.find((item) => item.id === 'alpha')?.hasRotationField).toBe(true);
});

test('inspector rotation steps write and then delete the rotation field', async () => {
  const app = await open('./OcstateTestApp.tsx', { platform: 'windows', width: 1100, height: 760 });
  expect(app.shows('alpha')).toBe(true);
  await app.press('id:tree-row:alpha >> role:treeitem');
  await app.waitFor('id:ocstate-inspector');
  await app.press('ocstate-rotation-step-15');
  expect(parseDoc(app).entities.alpha?.rotation).toBe(15);
  await app.press('ocstate-rotation-step-15');
  expect(parseDoc(app).entities.alpha?.rotation).toBe(30);
  await app.press('ocstate-rotation-reset');
  expect('rotation' in (parseDoc(app).entities.alpha ?? {})).toBe(false);
  expect(app.texts('ocstate-last-intent')[0]).toContain('"degrees":0');
});

test('face switcher changes the entity face through a tab intent', async () => {
  const app = await open('./OcstateTestApp.tsx', { platform: 'windows', width: 1100, height: 760 });
  await app.press('id:tree-row:alpha >> role:treeitem');
  await app.waitFor('id:ocstate-inspector');
  await app.press('role:tab[back]');
  expect(parseDoc(app).entities.alpha?.face).toBe('back');
  expect(app.texts('ocstate-last-intent')[0]).toContain('"type":"set-face"');
});

test('slot editor moves an off-table entity into the hand slot', async () => {
  const app = await open('./OcstateTestApp.tsx', { platform: 'windows', width: 1100, height: 760 });
  await app.press('id:tree-row:table >> role:treeitem');
  await app.waitFor('id:ocstate-inspector');
  await app.press('id:ocstate-slot-select-table-hand >> role:combobox');
  await app.waitFor('loose · card');
  await app.press('loose · card');
  await app.press('ocstate-slot-add-table-hand');
  expect(parseDoc(app).entities.table?.slots?.hand).toContain('loose');
  await app.press('ocstate-slot-remove-table-hand-loose');
  expect(parseDoc(app).entities.table?.slots?.hand).toEqual(['gamma']);
});

test('arrange radio stores row on the face layout', async () => {
  const app = await open('./OcstateTestApp.tsx', { platform: 'windows', width: 1100, height: 760 });
  await app.press('id:tree-row:table >> role:treeitem');
  await app.waitFor('id:ocstate-inspector');
  await app.press('role:radio[deck: Row]');
  expect(parseDoc(app).objects.table?.faces?.default?.layout?.deck?.arrange).toBe('row');
});

test('zoom in button raises the stage zoom readout', async () => {
  const app = await open('./OcstateTestApp.tsx', { platform: 'windows', width: 1100, height: 760 });
  const before = Number.parseInt(app.texts('ocstate-zoom')[0] ?? '0', 10);
  await app.press('Zoom in');
  const after = Number.parseInt(app.texts('ocstate-zoom')[0] ?? '0', 10);
  expect(after).toBeGreaterThan(before);
});
