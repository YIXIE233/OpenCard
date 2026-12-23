import { expect, open, test } from 'nsh/test';
import type { FontFaceIdentity } from './FontSpecimenModel';
import {
  fontPhysicalKey,
  formatUnicodeRanges,
  GLYPH_GRID_COLUMNS,
  GLYPH_GRID_ROWS,
  GLYPH_GRID_SAMPLE,
  samePhysicalFont,
  specimenSizes,
} from './FontSpecimenModel';

test('physical identity separates scope, digest, face, and axes', () => {
  const base: FontFaceIdentity = {
    scopeId: 'project', byteDigest: 'aaaa', faceIndex: 0, axes: [],
  };
  expect(samePhysicalFont(base, { ...base })).toBe(true);
  expect(fontPhysicalKey(base)).not.toBe(
    fontPhysicalKey({ ...base, scopeId: 'system' }));
  expect(fontPhysicalKey(base)).not.toBe(
    fontPhysicalKey({ ...base, byteDigest: 'bbbb' }));
  expect(fontPhysicalKey(base)).not.toBe(
    fontPhysicalKey({ ...base, faceIndex: 1 }));
  const axis400: FontFaceIdentity = {
    ...base,
    axes: [{ tag: 'wght', min: 100, max: 900, defaultValue: 400, value: 400 }],
  };
  const axis700: FontFaceIdentity = {
    ...base,
    axes: [{ tag: 'wght', min: 100, max: 900, defaultValue: 400, value: 700 }],
  };
  expect(fontPhysicalKey(axis400)).not.toBe(fontPhysicalKey(axis700));
  expect(fontPhysicalKey(base)).not.toBe(fontPhysicalKey(axis400));
});

test('specimen tiers and glyph grid probe are the native 1 : .5 : .25 / 8x4', () => {
  expect(specimenSizes(128)).toEqual([128, 64, 32]);
  expect(GLYPH_GRID_COLUMNS).toBe(8);
  expect(GLYPH_GRID_ROWS).toBe(4);
  expect([...GLYPH_GRID_SAMPLE].length).toBe(32);
  expect(formatUnicodeRanges([{ start: 0x4e00, end: 0x9fff }]))
    .toBe('U+4E00-9FFF');
});

test('diff keeps same-name fonts isolated and syncs one live sample', async () => {
  const app = await open('./FontDiffTestApp.tsx', { width: 1160, height: 860 });
  await app.waitFor('side-before-caption');
  const beforeCaption = app.texts('side-before-caption').join(' ');
  const afterCaption = app.texts('side-after-caption').join(' ');
  expect(beforeCaption).toContain('aaaaaaaa');
  expect(afterCaption).toContain('bbbbbbbb');
  expect(beforeCaption).not.toContain('bbbbbbbb');
  expect(afterCaption).not.toContain('aaaaaaaa');
  const callsBefore = Number(
    (app.texts('calls')[0] ?? 'calls:0').split(':')[1] ?? '0');
  expect(callsBefore).toBeGreaterThan(0);
  await app.clear('sample');
  await app.type('sample', 'SharedSampleXYZ');
  await app.waitFor('SharedSampleXYZ');
  expect(app.texts('side-before-sample').join(' ')).toContain('SharedSampleXYZ');
  expect(app.texts('side-after-sample').join(' ')).toContain('SharedSampleXYZ');
  await app.waitUntil(() => {
    const now = Number((app.texts('calls')[0] ?? 'calls:0').split(':')[1] ?? '0');
    return now > callsBefore;
  });
});

test('swap exchanges the physical fonts between sides', async () => {
  const app = await open('./FontDiffTestApp.tsx', { width: 1160, height: 860 });
  await app.waitFor('side-before-caption');
  await app.press('role:button[Swap]');
  await app.waitUntil(() =>
    app.texts('side-before-caption').join(' ').includes('bbbbbbbb'));
  expect(app.texts('side-before-caption').join(' ')).toContain('bbbbbbbb');
  expect(app.texts('side-after-caption').join(' ')).toContain('aaaaaaaa');
  await app.press('role:button[Swap]');
  await app.waitUntil(() =>
    app.texts('side-before-caption').join(' ').includes('aaaaaaaa'));
  expect(app.texts('side-before-caption').join(' ')).toContain('aaaaaaaa');
});
