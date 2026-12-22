import { expect, open, test } from 'nsh/test';

test('color field previews while typing and commits on submit', async () => {
  const app = await open('./ColorPickerTestApp.tsx');
  await app.clear('Color');
  await app.type('Color', '#445566');
  await app.waitFor('text:preview: #445566 / commit: none');
  expect(app.texts().join(' ')).toContain('commit: none');
  await app.submit('Color');
  await app.waitFor('text:preview: #445566 / commit: #445566');
});

test('hovered presets preview without committing, Escape restores the previous value', async () => {
  const app = await open('./ColorPickerTestApp.tsx', { platform: 'windows', width: 800, height: 600 });
  await app.press('role:button[Swatch]');
  await app.hover('role:button[#F14C4C]');
  expect(app.texts()).toContain('preview: #F14C4C / commit: none');
  await app.keyboard.press('Escape');
  expect(app.texts()).toContain('preview: #112233 / commit: none');
});

test('the saturation plane emits live previews followed by a single commit on release', async () => {
  const app = await open('./ColorPickerTestApp.tsx', { platform: 'linux', width: 800, height: 600 });
  await app.press('role:button[Swatch]');
  await app.drag('role:adjustable[Saturation and brightness]', { x: 65, y: 20 });
  const events = app.texts('events')[0].split(',');
  expect(events[0]).toBe('preview');
  expect(events.filter(e => e === 'commit')).toHaveLength(1);
  expect(events[events.length - 1]).toBe('commit');
});
