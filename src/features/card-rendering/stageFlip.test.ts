import { expect, test } from 'nsh/test';
import {
  FLIP_BREAKPOINT, cubicBezierY, flipAngleDeg, flipAngleSamples, flipTransformParts,
  resolveFlipDuration, visibleFace,
} from './faceFlip';

function bits(value: number): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value);
  return view.getUint32(0);
}

test('breakpoint is the adjacent f32 just below 0.5', () => {
  expect(FLIP_BREAKPOINT < 0.5).toBe(true);
  expect(bits(FLIP_BREAKPOINT)).toBe(0x3effffff);
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, bits(FLIP_BREAKPOINT) + 1);
  expect(view.getFloat32(0)).toBe(0.5);
  expect(visibleFace(0)).toBe('front');
  expect(visibleFace(0.49)).toBe('front');
  expect(visibleFace(FLIP_BREAKPOINT)).toBe('front');
  expect(visibleFace(0.5)).toBe('back');
  expect(visibleFace(0.51)).toBe('back');
  expect(visibleFace(1)).toBe('back');
});

test('flipAngleDeg goes 0 -> -90 -> 0 monotonically in both halves', () => {
  expect(flipAngleDeg(0)).toBe(0);
  expect(flipAngleDeg(1)).toBe(0);
  expect(Math.abs(flipAngleDeg(0.5) + 90) < 1e-9).toBe(true);
  let prev = -Infinity;
  for (let i = 0; i < 10; i += 1) {
    const angle = flipAngleDeg(i / 20);
    expect(angle >= prev).toBe(true);
    prev = angle;
  }
  prev = -Infinity;
  for (let i = 10; i <= 20; i += 1) {
    const angle = flipAngleDeg(i / 20);
    expect(angle >= prev).toBe(true);
    prev = angle;
  }
  expect(flipAngleDeg(0.25) > 0 && flipAngleDeg(0.25) < 45).toBe(true);
});

test('cubicBezierY endpoints and symmetric midpoint', () => {
  expect(cubicBezierY(0, 0.42, 0, 1, 1)).toBe(0);
  expect(cubicBezierY(1, 0.42, 0, 1, 1)).toBe(1);
  expect(Math.abs(cubicBezierY(0.5, 0, 0, 1, 1) - 0.5) < 1e-6).toBe(true);
});

test('samples span 0..1 with -90deg at the midpoint and parts use 3x width perspective', () => {
  const samples = flipAngleSamples(21);
  expect(samples.input[0]).toBe(0);
  expect(samples.input[20]).toBe(1);
  expect(samples.output[10] - 180).toBe(-90);
  expect(samples.output.every((angle, i) => !i || angle >= samples.output[i - 1])).toBe(true);
  expect(flipTransformParts(200, 45)).toEqual([{ perspective: 600 }, { rotateY: '45deg' }]);
});

test('resolveFlipDuration zero means instant (reduced/off)', () => {
  expect(resolveFlipDuration(150)).toBe(150);
  expect(resolveFlipDuration(0)).toBe(0);
  expect(resolveFlipDuration(-5)).toBe(0);
  expect(resolveFlipDuration(Number.NaN)).toBe(0);
});
