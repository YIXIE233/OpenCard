// Pure model helpers for the native rich-text editor: snapshot types,
// mm to pt conversion, the append-only IME sink buffer, atom hit logic,
// and source diagnostics (UTF-16 offsets to 1-based line/col).

export interface RichCaret {
  x: number;
  y: number;
  height: number;
  cross: number;
  vertical: boolean;
  line: number;
}

export interface RichRect {
  x: number;
  y: number;
  width: number;
  height: number;
  line: number;
}

export interface RichDiagnostic {
  code: string;
  offset: number;
  message: string;
}

export interface RichStylePaint {
  color: string;
  width: number;
}

export interface RichShadowPaint {
  color: string;
  offsetX: number;
  offsetY: number;
  blur: number;
}

export interface RichAtomStyle {
  fontFamily: string;
  fontSize: number;
  weight: string;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color: string;
  backgroundColor: string | null;
  letterSpacing: number;
  fillSource: string | null;
  stroke: RichStylePaint | null;
  shadow: RichShadowPaint | null;
}

export interface RichAtomSnap {
  kind: 'binding' | 'icon' | 'image';
  label: string;
  dslStart: number;
  dslEnd: number;
  x: number;
  y: number;
  width: number;
  height: number;
  pill: boolean;
  style: RichAtomStyle;
}

export interface RichPreviewSnap {
  color: string | null;
  backgroundColor: string | null;
}

export type RichImeState = 'idle' | 'composing' | 'ending' | 'flush';

export interface RichSnapshot {
  rev: string;
  source: string;
  mode: 'rich' | 'source';
  selection: { start: number; end: number; valid: boolean };
  diagnostics: RichDiagnostic[];
  historyLen: number;
  canUndo: boolean;
  canRedo: boolean;
  ime: RichImeState;
  preedit: string | null;
  preview: RichPreviewSnap | null;
  caret: RichCaret | null;
  selectionRects: RichRect[];
  atoms: RichAtomSnap[];
  frameId: number;
  frameWidth: number;
  frameHeight: number;
  contentWidthMm: number;
  contentHeightMm: number;
  layoutError: string | null;
  bindingQuery: string | null;
  iconQuery: string | null;
}

export const PT_PER_MM = 96 / 25.4;

export function mmToPt(mm: number, zoom: number): number {
  return mm * PT_PER_MM * zoom;
}

export function ptToMm(pt: number, zoom: number): number {
  return pt / PT_PER_MM / zoom;
}

/** Selection fill: full strength focused, 28% when unfocused. */
export function selectionOpacity(focused: boolean): number {
  return focused ? 0.35 : 0.28;
}

/** The native sink is append-only; onChange carries the whole buffer. */
export function sinkDelta(
  oldBuffer: string,
  newText: string,
): string {
  if (newText.startsWith(oldBuffer)) {
    return newText.slice(oldBuffer.length);
  }
  return newText;
}

/** Keep the sink buffer short so appends stay cheap to diff. */
export function nextSinkBuffer(newText: string): string {
  return newText.length > 512 ? '' : newText;
}

/** First atom rect (mm) containing the point, or -1. */
export function atomAtPoint(
  atoms: RichAtomSnap[],
  xMm: number,
  yMm: number,
): number {
  for (let i = 0; i < atoms.length; i += 1) {
    const a = atoms[i];
    const inX = xMm >= a.x && xMm <= a.x + a.width;
    const inY = yMm >= a.y && yMm <= a.y + a.height;
    if (inX && inY) return i;
  }
  return -1;
}

export function isAtomSelected(
  atom: RichAtomSnap,
  sel: { start: number; end: number; valid: boolean },
): boolean {
  return sel.valid && sel.start === atom.dslStart && sel.end === atom.dslEnd;
}

/** 1-based line/col for a UTF-16 offset (surrogates count once). */
export function diagnosticLineCol(
  source: string,
  utf16Offset: number,
): { line: number; col: number } {
  let line = 1;
  let col = 1;
  let units = 0;
  for (const ch of source) {
    if (units >= utf16Offset) break;
    units += ch.length;
    if (ch === '\n') {
      line += 1;
      col = 1;
    } else {
      col += 1;
    }
  }
  return { line, col };
}

export function atomReplacement(
  kind: 'binding' | 'icon',
  text: string,
): string {
  if (kind === 'binding') return '{{' + text + '}}';
  return '@icon(' + text + ')';
}

export function clampBubbleX(
  xPt: number,
  containerWidthPt: number,
  bubbleWidthPt: number,
): number {
  const maxX = Math.max(0, containerWidthPt - bubbleWidthPt);
  return Math.min(Math.max(0, xPt), maxX);
}

export type ClickKind = 'single' | 'double';

export function clickKind(
  last: { x: number; y: number; t: number },
  x: number,
  y: number,
  count: number,
  now: number,
): ClickKind {
  if (count >= 2) return 'double';
  const near = Math.abs(x - last.x) < 4
    && Math.abs(y - last.y) < 4;
  const twice = now - last.t < 450 && near;
  return twice ? 'double' : 'single';
}
