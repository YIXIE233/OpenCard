import { expect, open, test } from 'nsh/test';
import {
  clampPdfPage, clampPdfZoom, classifyPdfError, fitPdfZoom, formatPdfZoom, parsePdfPageInput,
  pdfGlyphAt, pdfSelection, searchPdfPage, zoomPdfByStep,
} from './PdfViewerModel';
import type { PdfPageTextRun } from './PdfViewerModel';

const run = (text: string, x: number, y: number, width: number): PdfPageTextRun => ({
  text, x, y, width, height: 10,
});
const get = (app: { texts: (id: string) => string[] }, id: string) => app.texts(id).join('');
const waitText = (app: { texts(id: string): string[];
  waitUntil: (fn: () => boolean, opts: { timeout: number }) => Promise<void> },
  id: string, value: string) => app.waitUntil(() => get(app, id) === value, { timeout: 15000 });

test('pdf model clamps zoom/page and steps at safer boundaries', () => {
  expect(clampPdfZoom(1000)).toBe(400);
  expect(clampPdfZoom(1)).toBe(25);
  expect(clampPdfZoom(Number.NaN)).toBe(100);
  expect(zoomPdfByStep(100, 1)).toBe(125);
  expect(zoomPdfByStep(400, 1)).toBe(400);
  expect(zoomPdfByStep(100, -1)).toBe(80);
  expect(clampPdfPage(99, 3)).toBe(3);
  expect(clampPdfPage(0, 3)).toBe(1);
  expect(parsePdfPageInput('junk', 3, 2)).toBe(2);
  expect(parsePdfPageInput(' 2 ', 3, 1)).toBe(2);
  expect(parsePdfPageInput('', 3, 2)).toBe(2);
  expect(parsePdfPageInput('99', 3, 1)).toBe(3);
  expect(fitPdfZoom({
    mode: 'width', viewportWidth: 656, viewportHeight: 900, pageWidthPt: 600, pageHeightPt: 800,
  })).toBe(100);
  expect(formatPdfZoom(140.7)).toBe('141%');
});

test('pdf unicode search is non-overlapping and maps highlight rects', () => {
  const runs = [run('Atlas atlas', 0, 0, 110), run('潮汐潮汐', 0, 20, 80)];
  const latin = searchPdfPage(runs, 'atlas');
  expect(latin.count).toBe(2);
  expect(latin.hasText).toBe(true);
  expect(Math.abs(latin.matches[0]!.rect.width - 50)).toBeLessThan(0.001);
  expect(searchPdfPage(runs, '潮汐').count).toBe(2);
  expect(searchPdfPage([run('aaa', 0, 0, 30)], 'aa').count).toBe(1);
  expect(searchPdfPage([], 'x').hasText).toBe(false);
  expect(searchPdfPage([run('  ', 0, 0, 10)], 'x').hasText).toBe(false);
  const spanning = searchPdfPage([run('ab', 0, 0, 10), run('cd', 20, 0, 10)], 'bc');
  expect(spanning.count).toBe(1);
  expect(spanning.matches[0]!.rect.x).toBe(5);
  expect(spanning.matches[0]!.rect.width).toBe(20);
  expect(classifyPdfError('Encrypted PDF: password required')).toBe('encrypted');
  expect(classifyPdfError('corrupt xref stream')).toBe('corrupt');
  expect(classifyPdfError('something odd')).toBe('unknown');
});

test('pdf editor paginates, jumps, zooms, fits and searches current page', async () => {
  const app = await open('./PdfPreviewTestApp.tsx', { platform: 'windows', width: 900, height: 700 });
  await waitText(app, 'pdf-page-label', '1 / 3');
  await app.waitFor('pdf-fake-page');
  const initialBedW = app.layout('pdf-bed')!.width;
  const initialFit = formatPdfZoom(fitPdfZoom({
    mode: 'width', viewportWidth: initialBedW, viewportHeight: 0, pageWidthPt: 600, pageHeightPt: 800,
  }));
  await waitText(app, 'pdf-zoom-label', initialFit);
  await app.press('pdf-next');
  await waitText(app, 'pdf-page-label', '2 / 3');
  await app.press('pdf-find');
  await app.waitFor('pdf-search-count');
  expect(get(app, 'pdf-search-count')).toBe('无文本层');
  await app.press('pdf-search-close');
  await app.press('pdf-prev');
  await waitText(app, 'pdf-page-label', '1 / 3');
  await app.keyboard.press('ctrl+f');
  await app.waitFor('pdf-search-input');
  await app.type('pdf-search-input', 'atlas');
  await waitText(app, 'pdf-search-count', '2 处匹配');
  expect(app.shows('pdf-search-highlight-0')).toBe(true);
  await app.keyboard.press('escape');
  await app.wait(300);
  expect(app.shows('pdf-search-input')).toBe(false);
  await app.press('pdf-zoom-200');
  await waitText(app, 'pdf-zoom-label', '200%');
  await app.press('pdf-zoom-in');
  await waitText(app, 'pdf-zoom-label', '250%');
  await app.press('pdf-zoom-out');
  await waitText(app, 'pdf-zoom-label', '200%');
  await app.press('pdf-fit-width');
  const bedW = app.layout('pdf-bed')!.width;
  const expectedFit = formatPdfZoom(fitPdfZoom({
    mode: 'width', viewportWidth: bedW, viewportHeight: 0, pageWidthPt: 600, pageHeightPt: 800,
  }));
  await waitText(app, 'pdf-zoom-label', expectedFit);
  await app.type('pdf-page-input', '99');
  await app.submit('pdf-page-input');
  await waitText(app, 'pdf-page-label', '3 / 3');
  expect(app.enabled('pdf-next')).toBe(false);
});

test('pdf encrypted strip offers system-default open', async () => {
  const app = await open('./PdfCorruptTestApp.tsx', { platform: 'windows', width: 900, height: 700 });
  await app.waitFor('pdf-error-strip');
  expect(get(app, 'pdf-error').includes('加密的 PDF')).toBe(true);
  await app.press('pdf-open-system');
  await waitText(app, 'pdf-system-opened', 'opened');
});

test('glyph selection keeps original line breaks in both drag directions', () => {
  const runs = [run('A', 0, 0, 10), run('\n', 0, 0, 0), run('中', 0, 20, 10)];
  const last = pdfGlyphAt(runs, 2, 22);
  expect(last).toBe(2);
  expect(pdfGlyphAt(runs, 99, 50)).toBe(-1);
  expect(pdfSelection(runs, last, 0).map(r => r.text).join('')).toBe('A\n中');
  expect(pdfSelection(runs, 0, last).map(r => r.text).join('')).toBe('A\n中');
});

test('document search jumps outside visible pages, wraps, rotates and dispatches OS operations', async () => {
  const app = await open('./PdfDocumentTestApp.tsx', { platform: 'windows', width: 900, height: 700 });
  await waitText(app, 'pdf-page-label', '1 / 5');
  await app.press('pdf-find');
  await app.type('pdf-search-input', 'needle');
  await waitText(app, 'pdf-page-label', '3 / 5');
  expect(get(app, 'pdf-search-count')).toBe('2 处匹配');
  await app.waitFor('pdf-search-highlight-0-0');
  await app.press('pdf-hit-next');
  await waitText(app, 'pdf-page-label', '5 / 5');
  await app.waitFor('pdf-search-highlight-1-0');
  await app.press('pdf-hit-next');
  await waitText(app, 'pdf-page-label', '3 / 5');
  await app.press('pdf-search-close');
  expect(app.shows('pdf-search-highlight-0-0')).toBe(false);
  await app.press('pdf-rotate');
  await app.waitUntil(() => app.layout('pdf-sheet')?.width === 800);
  await app.press('pdf-print');
  await waitText(app, 'action', 'print');
  await app.press('pdf-save-as');
  await waitText(app, 'action', 'save');
});

test('drag-copy crosses lines; wheel exposes consecutive PDF pages simultaneously', async () => {
  const app = await open('./PdfDocumentTestApp.tsx', { platform: 'windows', width: 900, height: 700 });
  await waitText(app, 'pdf-page-label', '1 / 5');
  await app.waitFor('sheet-1');
  await app.drag('sheet-1', { x: 0, y: 60 });
  await app.waitFor('pdf-selected-2');
  await app.keyboard.press('ctrl+c');
  await waitText(app, 'copied', '甲/乙');
  await app.wheel('pdf-bed', { y: 240 });
  await app.waitFor('sheet-2');
  expect(app.shows('sheet-1')).toBe(true);
});
