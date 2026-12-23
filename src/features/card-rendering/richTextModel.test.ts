import { expect, test } from 'nsh/test';
import {
  atomAtPoint, atomReplacement, clampBubbleX, clickKind,
  diagnosticLineCol, isAtomSelected, mmToPt, nextSinkBuffer,
  ptToMm, selectionOpacity, sinkDelta,
} from './richTextModel';
import type { RichAtomSnap } from './richTextModel';

test('mm to pt conversion scales with zoom and round-trips', () => {
  expect(mmToPt(25.4, 1)).toBeCloseTo(96);
  expect(mmToPt(25.4, 2)).toBeCloseTo(192);
  expect(ptToMm(96, 1)).toBeCloseTo(25.4);
  expect(ptToMm(mmToPt(10, 3), 3)).toBeCloseTo(10);
});

test('unfocused selection stays at 28 percent opacity', () => {
  expect(selectionOpacity(false)).toBe(0.28);
  expect(selectionOpacity(true)).toBeGreaterThan(0.28);
});

test('sink delta is append-only and the buffer resets past 512', () => {
  expect(sinkDelta('ab', 'abcd')).toBe('cd');
  expect(sinkDelta('ab', 'xy')).toBe('xy');
  expect(sinkDelta('', 'a')).toBe('a');
  expect(nextSinkBuffer('x'.repeat(20))).toHaveLength(20);
  expect(nextSinkBuffer('x'.repeat(600))).toBe('');
});

test('diagnostic line and col are 1-based and surrogate aware', () => {
  expect(diagnosticLineCol('abc', 0)).toEqual({ line: 1, col: 1 });
  expect(diagnosticLineCol('abc\ndef', 4)).toEqual({ line: 2, col: 1 });
  expect(diagnosticLineCol('a\u{1F600}b', 2)).toEqual({ line: 1, col: 3 });
  expect(diagnosticLineCol('a\u{1F600}b', 3)).toEqual({ line: 1, col: 3 });
  expect(diagnosticLineCol('a\u{1F600}b', 4)).toEqual({ line: 1, col: 4 });
});

const atom = (over: Partial<RichAtomSnap>): RichAtomSnap => ({
  kind: 'binding',
  label: 'hero.hp',
  dslStart: 3,
  dslEnd: 12,
  x: 10,
  y: 5,
  width: 20,
  height: 6,
  pill: true,
  style: {
    fontFamily: 'Arial', fontSize: 4, weight: 'Normal', italic: false,
    underline: false, strikethrough: false, color: '#000000',
    backgroundColor: null, letterSpacing: 0, fillSource: null,
    stroke: null, shadow: null,
  },
  ...over,
});

test('atom hit test and selection match use DSL ranges', () => {
  const atoms = [atom({}), atom({ kind: 'icon', x: 40, dslStart: 20, dslEnd: 28 })];
  expect(atomAtPoint(atoms, 15, 7)).toBe(0);
  expect(atomAtPoint(atoms, 31, 7)).toBe(-1);
  expect(atomAtPoint(atoms, 45, 7)).toBe(1);
  const sel = { start: 3, end: 12, valid: true };
  expect(isAtomSelected(atoms[0], sel)).toBe(true);
  expect(isAtomSelected(atoms[0], { ...sel, valid: false })).toBe(false);
});

test('atom replacement wraps bindings and icons', () => {
  expect(atomReplacement('binding', 'hero.hp')).toBe('{{hero.hp}}');
  expect(atomReplacement('icon', 'home')).toBe('@icon(home)');
});

test('bubble x clamps inside the container', () => {
  expect(clampBubbleX(500, 300, 170)).toBe(130);
  expect(clampBubbleX(-5, 300, 170)).toBe(0);
  expect(clampBubbleX(50, 300, 170)).toBe(50);
});

test('click kind detects double clicks by count and timing', () => {
  const last = { x: 10, y: 10, t: 1000 };
  expect(clickKind(last, 11, 11, 1, 1200)).toBe('double');
  expect(clickKind(last, 11, 11, 1, 2000)).toBe('single');
  expect(clickKind(last, 90, 90, 1, 1100)).toBe('single');
  expect(clickKind(last, 90, 90, 2, 1100)).toBe('double');
});
