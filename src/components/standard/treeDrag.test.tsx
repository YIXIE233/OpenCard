import { expect, open, test } from 'nsh/test';

// The Windows agent can drop but cannot pause a drag. Check intermediate states on the headless engine.
const trees = (noHints = false) => open('./TreeTestApp.tsx', {
  platform: 'windows', width: 500, height: 480, host: { params: { drag: true, noHints } },
});
const row = (name: string) => 'id:source >> id:tree-row:' + name + ' >> role:treeitem';

test('a drag without a stationary hold still carries the selected rows', async () => {
  const app = await trees();
  await app.drag(row('Pressed'), row('Target'), { hold: 0 });
  expect(app.texts('id:move-result')).toEqual(['source:First,Pressed:Target:inside']);
});

test('four points starts dragging, suppressing the synthetic click but not the next press', async () => {
  const app = await open('./TreeTestApp.tsx', {
    platform: 'windows', width: 500, height: 480, clock: {}, host: { params: { drag: true, click: true } },
  });
  await app.dragAndHold(row('Pressed'), { x: 3 });
  expect(app.shows('id:tree-drag-card')).toBe(false);
  await app.drop();
  expect(app.texts('id:move-result')).toEqual(['none']);
  const selection = app.texts('id:last-selection');
  await app.dragAndHold(row('Target'), { x: 4 });
  expect(app.texts('id:tree-drag-card')).toEqual(['Target']);
  await app.drop();
  expect(app.texts('id:move-result')).toEqual(['source:Target:Target:inside']);
  expect(app.texts('id:last-selection')).toEqual(selection);
  await app.press(row('First'));
  expect(app.texts('id:last-selection')).toEqual(['First']);
});

test('moving within the same band resolves once and commits the plan, not the pointer row', async () => {
  const app = await open('./TreeTestApp.tsx', {
    platform: 'windows', width: 500, height: 480, host: { params: { drag: true, redirect: true } },
  });
  await app.dragAndHold(row('Target'), { x: 120 });
  expect(app.texts('id:tree-drag-hint')).toEqual(['Into folder']);
  await app.drop();
  expect(app.texts('id:move-result')).toEqual(['source:Target:First:inside']);
  expect(app.texts('id:plan-calls')).toEqual(['1']);
});

test('the drag shows the pressed row, not the first selection, and Escape prevents a move', async () => {
  const app = await trees();
  await app.dragAndHold(row('Pressed'), row('Target'));
  expect(app.texts('id:tree-drag-card').join('')).toBe('Pressed2');
  expect(app.texts('id:tree-drag-hint')).toEqual(['Move here']);
  const target = app.layout(row('Target'))!;
  const curve = app.layout('id:tree-drag-curve')!;
  expect(curve.height).toBe(52);
  expect(curve.y + curve.height - 10).toBeCloseTo(target.y + target.height / 2);
  expect(app.layout('id:tree-drag-card')!.width).toBeGreaterThan(48);
  await app.keyboard.press('Escape');
  await app.drop();
  expect(app.texts('id:move-result')).toEqual(['none']);
  expect(app.shows('id:tree-drag-card')).toBe(false);
});

test('a short drag has a ghost but no curve or explanation until half a row', async () => {
  const app = await trees();
  await app.dragAndHold(row('Pressed'), { x: 10 });
  expect(app.shows('id:tree-drag-card')).toBe(true);
  expect(app.shows('id:tree-drag-curve')).toBe(false);
  expect(app.shows('id:tree-drag-hint')).toBe(false);
  await app.drop();
});

test('over a different tree the source still previews a denied drop', async () => {
  const app = await trees();
  await app.dragAndHold(row('Pressed'), 'id:other >> id:tree-row:Target >> role:treeitem');
  expect(app.texts('id:tree-drag-card').join('')).toBe('Pressed2');
  expect(app.shows('id:tree-drag-hint')).toBe(true);
  await app.drop();
  expect(app.texts('id:move-result')).toEqual(['none']);
});

test('holding in the last row scrolls past overscan and drops onto the newly revealed row', async () => {
  const app = await open('./TreeTestApp.tsx', {
    platform: 'windows', width: 500, height: 480, clock: {}, host: { params: { drag: true, scroll: true } },
  });
  // 20 DIP from the bottom: inside the original row-height edge band but outside NSH's 16 DIP band.
  await app.dragAndHold(row('Pressed'), { y: 94 });
  await app.wait(1400);
  const target = app.texts('id:tree-drag-hint').join('').replace('Move onto ', '');
  expect(target).toMatch(/^Row [1-9]\d$/);
  const top = app.layout('id:source')!.y;
  const targetRow = app.layout(row(target))!;
  expect(app.layout('id:tree-drag-curve')!.y + 10).toBeCloseTo(top);
  expect(top + 140 - targetRow.y).toBeGreaterThanOrEqual(0);
  expect(top + 140 - targetRow.y).toBeLessThan(32);
  await app.drop();
  expect(app.texts('id:move-result')[0]).toContain('source:First,Pressed:' + target + ':');
});

test('hiding explanations keeps the ghost and still rejects a denied drop', async () => {
  const app = await trees(true);
  await app.dragAndHold(row('Pressed'), row('Blocked'));
  expect(app.texts('id:tree-drag-card').join('')).toBe('Pressed2');
  expect(app.shows('id:tree-drag-hint')).toBe(false);
  await app.keyboard.press('h');
  expect(app.texts('id:tree-drag-hint')).toEqual(['Refused']);
  await app.keyboard.press('h');
  await app.wait(200);
  expect(app.shows('id:tree-drag-hint')).toBe(false);
  expect(app.shows('id:tree-drag-card')).toBe(true);
  await app.drop();
  expect(app.texts('id:move-result')).toEqual(['none']);
});

test('filtering the source out during a gesture cancels instead of moving a stale selection', async () => {
  const app = await trees();
  await app.dragAndHold(row('Pressed'), row('Target'));
  expect(app.shows('id:tree-drag-card')).toBe(true);
  await app.keyboard.press('x');
  await app.wait(260);
  expect(app.shows(row('Pressed'))).toBe(false);
  expect(app.shows('id:tree-drag-card')).toBe(false);
  await app.drop();
  expect(app.texts('id:move-result')).toEqual(['none']);
});

const motionApp = (reducedMotion = false) => open('./TreeTestApp.tsx', {
  platform: 'windows', width: 500, height: 480, clock: {}, reducedMotion, host: { params: { drag: true } },
});

test('a refused drop takes the card back along the curve, without a second action', async () => {
  const app = await motionApp();
  await app.dragAndHold(row('Pressed'), row('Blocked'));
  expect(app.texts('id:tree-drag-hint')).toEqual(['Refused']);
  const start = app.layout('id:tree-drag-card')!.y;
  app.clock!.pause();
  await app.drop();
  expect(app.shows('id:tree-drag-curve')).toBe(true);
  await app.clock!.runFor(110);
  const midway = app.layout('id:tree-drag-card')!.y;
  expect(midway).toBeLessThan(start - 32);
  expect(midway).toBeGreaterThan(start - 64);
  await app.clock!.runFor(140);
  expect(app.shows('id:tree-drag-card')).toBe(false);
  expect(app.texts('id:move-result')).toEqual(['none']);
});

test('an accepted drop keeps its tip fixed until retraction finishes', async () => {
  const app = await motionApp();
  await app.dragAndHold(row('Pressed'), row('Target'));
  const start = app.layout('id:tree-drag-card')!.y;
  app.clock!.pause();
  await app.drop();
  expect(app.texts('id:move-result')).toEqual(['source:First,Pressed:Target:inside']);
  await app.clock!.runFor(110);
  expect(app.layout('id:tree-drag-card')!.y).toBe(start);
  expect(app.shows('id:tree-drag-curve')).toBe(true);
  await app.clock!.runFor(140);
  expect(app.shows('id:tree-drag-curve')).toBe(false);
});

test('reduced motion clears both line and ghost on release, even with the clock paused', async () => {
  const app = await motionApp(true);
  await app.dragAndHold(row('Pressed'), row('First'));
  const first = app.layout(row('First'))!;
  const card = app.layout('id:tree-drag-card')!;
  expect(card.y + card.height).toBeCloseTo(first.y + first.height / 2 - 12);
  app.clock!.pause();
  await app.drop();
  expect(app.shows('id:tree-drag-curve')).toBe(false);
  expect(app.shows('id:tree-drag-card')).toBe(false);
  expect(app.texts('id:move-result')).toEqual(['source:First,Pressed:First:inside']);
});
