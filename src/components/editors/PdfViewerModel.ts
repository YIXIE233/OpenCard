/**
 * PDF viewer pure model + typed native ports.
 *
 * Pixels never cross into TSX: the native host behind PdfViewerPorts.PdfPage
 * rasterizes with hayro and reports page text plus glyph-run boxes, so the
 * editor can search/highlight without a DOM text layer. Zoom is a percent
 * clamped to 25..400 (docs/FINAL_ARCHITECTURE.md section 3.7).
 */
import type { JSX } from 'nsh';
import type { OcViewProps } from '../base/control';

/** One glyph run: source text and its box in PDF points, origin top-left. */
export interface PdfPageTextRun {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfDocumentInfo {
  pageCount: number;
  pageWidthPt: number;
  pageHeightPt: number;
}

export interface PdfDocumentSearchHit {
  pageIndex: number;
  text: string;
  rect: { x0: number; y0: number; x1: number; y1: number };
  rects?: readonly { x0: number; y0: number; x1: number; y1: number }[];
  snippet?: string;
}

export interface PdfPageReady {
  source?: string;
  page: number;
  widthPt?: number;
  heightPt?: number;
  text: string;
  runs: readonly PdfPageTextRun[];
}

export interface PdfPageFailed {
  source?: string;
  page?: number;
  message: string;
  code?: string;
}

export type PdfViewerErrorKind = 'encrypted' | 'corrupt' | 'unsupported' | 'unknown';

/** Props of the native page host injected through PdfViewerPorts.PdfPage. */
export interface PdfNativePageProps extends OcViewProps {
  query?: string;
  source: string;
  page: number;
  zoomPercent: number;
  onReady?: (e: PdfPageReady) => void;
  onFailed?: (e: PdfPageFailed) => void;
}

export interface PdfViewerPorts {
  /** Native hayro page host: raster pixels + text/runs, debounced natively. */
  PdfPage?: (props: PdfNativePageProps) => JSX.Element;
  /** Resolve page count/size for a document; falls back to props when absent. */
  loadDocument?: (source: string) => Promise<PdfDocumentInfo>;
  /** Whole-document search supplied by the native PDF handle. */
  searchDocument?: (source: string, query: string) => Promise<readonly PdfDocumentSearchHit[]>;
  /** Hand the file to the OS default viewer (encrypted/corrupt recovery). */
  openWithSystem?: (source: string) => Promise<void> | void;
  print?: (source: string) => Promise<void> | void;
  saveAs?: (source: string) => Promise<void> | void;
  copyText?: (text: string) => Promise<void> | void;
}

export function pdfGlyphAt(runs: readonly PdfPageTextRun[], x: number, y: number, tolerance = 4) {
  let closest = -1;
  let distance = tolerance * tolerance;
  runs.forEach((r, i) => {
    if (r.width <= 0 || r.height <= 0) return;
    const dx = Math.max(0, r.x - x, x - r.x - r.width);
    const dy = Math.max(0, r.y - y, y - r.y - r.height);
    const d = dx * dx + dy * dy;
    if (d <= distance) { closest = i; distance = d; }
  });
  return closest;
}

export function pdfSelection(runs: readonly PdfPageTextRun[], start: number, end: number) {
  if (start < 0 || end < 0) return [];
  return runs.slice(Math.min(start, end), Math.max(start, end) + 1);
}

export const PDF_MIN_ZOOM = 25;
export const PDF_MAX_ZOOM = 400;
export const PDF_ZOOM_STEP = 1.25;
/** A4 at 72dpi in points; only a fallback until loadDocument reports real size. */
export const PDF_DEFAULT_PAGE_WIDTH_PT = 595.2756;
export const PDF_DEFAULT_PAGE_HEIGHT_PT = 841.8898;
/** Breathing room (px) subtracted from the bed size for fit modes. */
export const PDF_FIT_WIDTH_PADDING = 56;
export const PDF_FIT_PAGE_PADDING = 100;

const roundTenth = (v: number) => Math.round(v * 10) / 10;
const finiteOr = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);

export function clampPdfZoom(percent: number, fallback = 100): number {
  const v = finiteOr(percent, fallback);
  return roundTenth(Math.max(PDF_MIN_ZOOM, Math.min(PDF_MAX_ZOOM, v)));
}

export function zoomPdfByStep(percent: number, direction: 1 | -1): number {
  return clampPdfZoom(direction > 0 ? percent * PDF_ZOOM_STEP : percent / PDF_ZOOM_STEP);
}

export function clampPdfPage(page: number, total: number, fallback = 1): number {
  const max = Math.max(1, Math.floor(finiteOr(total, 1)));
  const n = Number.isFinite(page) ? Math.floor(page) : fallback;
  return Math.max(1, Math.min(max, n));
}

/** Parse the jump-to-page box: junk or empty input stays on the current page. */
export function parsePdfPageInput(text: string, total: number, current: number): number {
  const trimmed = text.trim();
  if (!trimmed) return clampPdfPage(current, total);
  return clampPdfPage(Number(trimmed), total, current);
}

export interface PdfFitInput {
  mode: 'width' | 'page';
  viewportWidth: number;
  viewportHeight: number;
  pageWidthPt: number;
  pageHeightPt: number;
}

export function fitPdfZoom(input: PdfFitInput): number {
  const w = finiteOr(input.pageWidthPt, PDF_DEFAULT_PAGE_WIDTH_PT);
  const h = finiteOr(input.pageHeightPt, PDF_DEFAULT_PAGE_HEIGHT_PT);
  if (input.mode === 'width') {
    return clampPdfZoom(((input.viewportWidth - PDF_FIT_WIDTH_PADDING) * 100) / w);
  }
  const scale = Math.min(
    (input.viewportWidth - PDF_FIT_WIDTH_PADDING) / w,
    (input.viewportHeight - PDF_FIT_PAGE_PADDING) / h,
  );
  return clampPdfZoom(scale * 100);
}

export function formatPdfZoom(percent: number): string {
  return String(Math.round(clampPdfZoom(percent))) + '%';
}

export interface PdfPan { x: number; y: number }
export interface PdfPanBounds {
  sheetWidth: number;
  sheetHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}

/** Clamp pan so the sheet stops once its far edge nears the bed edge. */
export function clampPdfPan(pan: PdfPan, bounds: PdfPanBounds): PdfPan {
  const maxX = Math.max(0, (bounds.sheetWidth - bounds.viewportWidth) / 2 + 40);
  const maxY = Math.max(0, bounds.sheetHeight - bounds.viewportHeight + 100);
  return {
    x: Math.max(-maxX, Math.min(maxX, finiteOr(pan.x, 0))),
    y: Math.max(-maxY, Math.min(60, finiteOr(pan.y, 0))),
  };
}


/** Classify a native load failure for the diagnostic-strip copy selection. */
export function classifyPdfError(message: string, code?: string): PdfViewerErrorKind {
  const haystack = (code ?? '') + ' ' + message;
  const lower = haystack.toLowerCase();
  if (/encrypt|password|protected|locked/.test(lower)) return 'encrypted';
  if (/unsupported|feature_unavailable|unavailable/.test(lower)) return 'unsupported';
  if (/corrupt|invalid|malformed|parse|xref|damaged/.test(lower)) return 'corrupt';
  return 'unknown';
}

export interface PdfSearchMatch { text: string; rect: PdfPageTextRun }
export interface PdfSearchResult {
  matches: PdfSearchMatch[];
  count: number;
  /** False when the page carries no extractable text (scanned image page). */
  hasText: boolean;
}

interface FoldedText {
  folded: string;
  /** Per folded code-unit index: original start index (code units) of its char. */
  startAt: number[];
  /** Per folded code-unit index: original end index (exclusive) of its char. */
  endAt: number[];
}

// Case-folding can change length (some code points lowercase to two code
// units), so keep an index map back into the original string for rect math.
function foldWithMap(text: string): FoldedText {
  let folded = '';
  const startAt: number[] = [];
  const endAt: number[] = [];
  let pos = 0;
  for (const ch of text) {
    const lower = ch.toLowerCase();
    for (let i = 0; i < lower.length; i++) {
      startAt.push(pos);
      endAt.push(pos + ch.length);
    }
    folded += lower;
    pos += ch.length;
  }
  return { folded, startAt, endAt };
}

function matchRect(
  runs: readonly PdfPageTextRun[], offsets: number[], start: number, end: number, text: string,
): PdfPageTextRun {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]!;
    const runStart = offsets[i]!;
    const runEnd = runStart + run.text.length;
    if (runEnd <= start || runStart >= end || run.text.length === 0) continue;
    const localStart = Math.max(start, runStart) - runStart;
    const localEnd = Math.min(end, runEnd) - runStart;
    const rx0 = run.x + (run.width * localStart) / run.text.length;
    const rx1 = run.x + (run.width * localEnd) / run.text.length;
    x0 = Math.min(x0, rx0); x1 = Math.max(x1, rx1);
    y0 = Math.min(y0, run.y); y1 = Math.max(y1, run.y + run.height);
  }
  if (!Number.isFinite(x0)) return { text, x: 0, y: 0, width: 0, height: 0 };
  return { text, x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

/**
 * Unicode-aware current-page search: non-overlapping, case-insensitive
 * matches over the concatenated run texts. Each match maps to the union box
 * of the runs it touches (intra-run position scaled by character fraction).
 */
export function searchPdfPage(runs: readonly PdfPageTextRun[], query: string): PdfSearchResult {
  const offsets: number[] = [];
  let full = '';
  for (const run of runs) { offsets.push(full.length); full += run.text; }
  const hasText = full.trim().length > 0;
  if (!hasText || !query.trim()) return { matches: [], count: 0, hasText };
  const hay = foldWithMap(full);
  const pin = foldWithMap(query).folded;
  const matches: PdfSearchMatch[] = [];
  let from = 0;
  for (;;) {
    const at = hay.folded.indexOf(pin, from);
    if (at < 0) break;
    const origStart = hay.startAt[at] ?? 0;
    const origEnd = hay.endAt[at + pin.length - 1] ?? origStart;
    const text = full.slice(origStart, origEnd);
    matches.push({ text, rect: matchRect(runs, offsets, origStart, origEnd, text) });
    from = at + Math.max(1, pin.length);
  }
  return { matches, count: matches.length, hasText };
}
