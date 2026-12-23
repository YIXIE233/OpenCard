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

test('both revision panes render isolated samples and synchronize edits without a swap strip', async () => {
  const app = await open('./FontDiffTestApp.tsx', { width: 1160, height: 860 });
  const requests = () => JSON.parse(app.texts('requests')[0] ?? '{}');
  await app.waitUntil(() => requests().sizes?.bbbbbbbb === 48);
  expect(requests().sizes.aaaaaaaa).toBe(48);
  expect(requests().samples.aaaaaaaa).toContain('虚怀若谷，持之以恒。');
  expect(app.shows('role:button[交换]')).toBe(false);
  expect(app.texts('side-before-caption')).toEqual(['Before']);
  expect(app.texts('side-after-caption')).toEqual(['After']);
  expect(app.shows('id:edit-sample')).toBe(false);
  expect(app.shows('id:font-larger')).toBe(false);
  await app.press('Change sample prop');
  await app.waitUntil(() => requests().samples.bbbbbbbb === 'SharedSampleXYZ');
  expect(requests().samples.aaaaaaaa).toBe('SharedSampleXYZ');
});

test('changing specimen size retains revision order and resets to four times base', async () => {
  const app = await open('./FontDiffTestApp.tsx', { width: 1160, height: 860 });
  const sizes = () => JSON.parse(app.texts('requests')[0] ?? '{}').sizes;
  await app.press('Change app font size');
  await app.waitUntil(() => sizes().aaaaaaaa === 64 && sizes().bbbbbbbb === 64);
  expect(app.texts('side-before-caption')).toEqual(['Before']);
  await app.press('Reset app font size');
  await app.waitUntil(() => sizes().aaaaaaaa === 48 && sizes().bbbbbbbb === 48);
});
