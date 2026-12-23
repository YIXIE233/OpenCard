import { PdfErrorStrip } from './PdfErrorStrip';
/**
 * Native NSH PDF preview editor (hayro raster via PdfViewerPorts).
 *
 * Thin view shell per FINAL_ARCHITECTURE section 2.2: pixels stay in the
 * native host, search/highlight run over reported glyph-run boxes, and all
 * intents (page, zoom, pan, search) are plain signals/callbacks here.
 * Zoom range 25..400 percent; the native document search spans every page.
 */
import { cleanup, Clipboard, computed, effect, keymap, linkedSignal, PanResponder, Scroll, signal, untracked, View } from 'nsh';
import type { GestureResponderEvent, KeyEvent } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import { OcButton } from '../base/OcButton';
import { OcIcon } from '../base/OcIcon';
import type { IconToken } from '../base/OcIcon';
import type { OcViewProps } from '../base/control';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcPanel } from '../base/OcPanel';
import { OcText } from '../base/OcText';
import {
  clampPdfPage, clampPdfPan, clampPdfZoom, classifyPdfError, fitPdfZoom, formatPdfZoom, parsePdfPageInput,
  pdfGlyphAt, pdfSelection, searchPdfPage, zoomPdfByStep,
  PDF_DEFAULT_PAGE_HEIGHT_PT, PDF_DEFAULT_PAGE_WIDTH_PT,
} from './PdfViewerModel';
import type {
  PdfDocumentSearchHit, PdfPageTextRun, PdfViewerErrorKind, PdfViewerPorts,
} from './PdfViewerModel';

export interface PdfPreviewEditorProps extends OcViewProps {
  source: string;
  fileName?: string;
  ports: PdfViewerPorts;
  initialPage?: number;
  initialZoom?: number;
  pageCount?: number;
  pageWidthPt?: number;
  pageHeightPt?: number;
  onPageChange?: (page: number) => void;
  onZoomChange?: (percent: number) => void;
}

interface PdfErrorState { kind: PdfViewerErrorKind; message: string }

export function PdfPreviewEditor(props: PdfPreviewEditorProps) {
  const theme = useOcTheme();
  const NativePage = props.ports.PdfPage;
  const page = signal(clampPdfPage(props.initialPage ?? 1, props.pageCount ?? 1));
  const total = signal(Math.max(1, Math.floor(props.pageCount ?? 1)));
  const zoom = signal(clampPdfZoom(props.initialZoom ?? 100));
  const draft = signal('');
  const pageW = signal(props.pageWidthPt ?? PDF_DEFAULT_PAGE_WIDTH_PT);
  const pageH = signal(props.pageHeightPt ?? PDF_DEFAULT_PAGE_HEIGHT_PT);
  const box = signal({ width: 0, height: 0 });
  const pan = signal({ x: 0, y: 0 });
  const pages = signal(new Map<number, readonly PdfPageTextRun[]>());
  const runs = () => pages().get(page()) ?? [];
  const selection = signal({ start: -1, end: -1 });
  const selected = computed(() => pdfSelection(runs(), selection().start, selection().end));
  const rotation = signal(0);
  const drawer = signal(false);
  const error = signal<PdfErrorState | null>(null);
  const searchOpen = signal(false);
  const query = signal('');
  const searchKey = computed(() => [props.source, searchOpen() ? query().trim() : ''] as const);
  const hits = linkedSignal<readonly PdfDocumentSearchHit[]>(() => { searchKey(); return []; });
  const active = linkedSignal(() => { searchKey(); return 0; });
  const documentSearchCount = linkedSignal<number | null>(() => { searchKey(); return null; });
  const documentReady = signal(!props.ports.loadDocument);
  let initialFitDone = props.initialZoom != null;
  let lastPos: { x: number; y: number } | null = null;
  let loadGeneration = 0;
  let previousSource = props.source;

  const swapped = () => rotation() % 180 !== 0;
  const sheetW = () => (swapped() ? pageH() : pageW()) * zoom() / 100;
  const sheetH = () => (swapped() ? pageW() : pageH()) * zoom() / 100;
  const stride = () => sheetH() + 16;
  const offset = () => (page() - 1) * stride() - pan().y;
  const start = computed(() => Math.max(1, Math.floor((offset() - 48) / stride()) + 1));
  const end = computed(() => Math.min(total(), Math.ceil((offset() + box().height) / stride())));
  const visiblePages = computed(() => Array.from({ length: Math.max(1, end() - start() + 1) }, (_, i) => start() + i));
  const panBounds = () => ({
    sheetWidth: sheetW(), sheetHeight: sheetH(),
    viewportWidth: box().width, viewportHeight: box().height,
  });
  const sheetLeft = () => Math.round((box().width - sheetW()) / 2 + pan().x);
  const sheetTop = (n: number) => 48 + (n - 1) * stride() - offset();
  const clearPageText = () => selection.set({ start: -1, end: -1 });
  const found = computed(() => searchPdfPage(runs(), query()));

  const setZoomPct = (value: number) => {
    const next = clampPdfZoom(value, zoom());
    if (next === zoom()) return;
    const ratio = next / zoom();
    zoom.set(next);
    pan.set(clampPdfPan({ x: pan().x * ratio, y: pan().y * ratio }, panBounds()));
  };
  const goPage = (target: number, toEnd = false) => {
    const next = clampPdfPage(target, total(), page());
    draft.set('');
    if (next !== page()) {
      clearPageText();
      error.set(null);
    }
    page.set(next);
    const maxY = Math.max(0, sheetH() - box().height + 100);
    pan.set({ x: 0, y: toEnd ? -maxY : 0 });
  };
  const jumpFromDraft = (text: string) => goPage(parsePdfPageInput(text, total(), page()));
  const applyPan = (dx: number, dy: number) => {
    const y = Math.max(0, Math.min(total() * stride() + 48 - box().height, offset() - dy));
    const next = clampPdfPage(Math.floor((y + Math.min(stride() / 2, box().height / 2)) / stride()) + 1, total());
    if (next !== page()) { clearPageText(); draft.set(''); }
    const x = clampPdfPan({ x: pan().x + dx, y: 0 }, panBounds()).x;
    page.set(next);
    pan.set({ x, y: (next - 1) * stride() - y });
  };
  const fitZoom = (mode: 'width' | 'page') => setZoomPct(fitPdfZoom({
    mode, viewportWidth: box().width, viewportHeight: box().height,
    pageWidthPt: swapped() ? pageH() : pageW(), pageHeightPt: swapped() ? pageW() : pageH(),
  }));
  const searchStatus = () => {
    const result = found();
    if (!query().trim()) return t(!props.ports.searchDocument && !result.hasText ? 'editorUi.pdf.noText' : 'editorUi.pdf.prompt');
    if (documentSearchCount() != null) {
      return t('editorUi.pdf.matches', { count: documentSearchCount() ?? 0 });
    }
    if (!result.hasText) return t('editorUi.pdf.noText');
    return t('editorUi.pdf.matches', { count: documentSearchCount() ?? result.count });
  };
  const effectiveError = (): PdfErrorState | null => {
    const current = error();
    if (current) return current;
    if (!NativePage) return { kind: 'unsupported', message: '' };
    return null;
  };

  effect(() => {
    const source = props.source;
    const generation = ++loadGeneration;
    if (source !== previousSource) {
      previousSource = source;
      initialFitDone = props.initialZoom != null;
      zoom.set(clampPdfZoom(props.initialZoom ?? 100));
      pages.set(new Map());
      rotation.set(0);
      documentReady.set(!props.ports.loadDocument);
      documentSearchCount.set(null);
      error.set(null);
      clearPageText();
      draft.set('');
      query.set('');
      total.set(Math.max(1, Math.floor(props.pageCount ?? 1)));
      page.set(clampPdfPage(props.initialPage ?? 1, props.pageCount ?? 1));
      pageW.set(props.pageWidthPt ?? PDF_DEFAULT_PAGE_WIDTH_PT);
      pageH.set(props.pageHeightPt ?? PDF_DEFAULT_PAGE_HEIGHT_PT);
      pan.set({ x: 0, y: 0 });
    }
    if (!source) return;
    const load = props.ports.loadDocument;
    if (!load) return;
    load(source).then((info) => {
      if (generation !== loadGeneration) return;
      total.set(Math.max(1, Math.floor(info.pageCount)));
      if (info.pageWidthPt > 0) pageW.set(info.pageWidthPt);
      if (info.pageHeightPt > 0) pageH.set(info.pageHeightPt);
      page.set(clampPdfPage(props.initialPage ?? untracked(page), info.pageCount));
      documentReady.set(true);
    }).catch((cause: unknown) => {
      if (generation !== loadGeneration) return;
      const message = cause instanceof Error ? cause.message : String(cause);
      error.set({ kind: classifyPdfError(message), message });
    });
    return () => { loadGeneration++; };
  });
  effect(() => {
    const width = box().width;
    if (documentReady() && !initialFitDone && width > 0) {
      initialFitDone = true;
      fitZoom('width');
    }
  });
  effect(() => {
    const search = props.ports.searchDocument;
    const [source, needle] = searchKey();
    if (!search || !source || !needle) return;
    let stale = false;
    const timer = setTimeout(() => void search(source, needle).then((result) => {
      if (stale) return;
      hits.set(result);
      documentSearchCount.set(result.length);
      if (result.length) seek(0);
    }).catch(() => {
      if (!stale) documentSearchCount.set(null);
    }), 150);
    return () => { stale = true; clearTimeout(timer); };
  });
  effect(() => { props.onPageChange?.(page()); });
  effect(() => { props.onZoomChange?.(zoom()); });

  cleanup(keymap.bind('mod+f', () => searchOpen.set(true)));
  effect(() => searchOpen() ? keymap.bind('escape', () => searchOpen.set(false), { when: 'always' }) : undefined);
  effect(() => {
    const text = selected().map(r => r.text).join('');
    if (text) return keymap.bind('mod+c', () => {
      if (props.ports.copyText) void props.ports.copyText(text);
      else void Clipboard.writeText(text);
    }, { when: 'notEditing' });
  });

  const handleBedKey = (e: KeyEvent) => {
    if (e.key === 'PageDown') goPage(page() + 1);
    else if (e.key === 'PageUp') goPage(page() - 1);
    else if (e.key === 'ArrowLeft') applyPan(-40, 0);
    else if (e.key === 'ArrowRight') applyPan(40, 0);
    else if (e.key === 'ArrowUp') applyPan(0, -40);
    else if (e.key === 'ArrowDown') applyPan(0, 40);
    else if (e.key === 'Escape') searchOpen.set(false);
  };
  const action = (testID: string, icon: IconToken, label: string, onPress: () => void, disabled = false) => (
    <OcButton testID={testID} accessibilityLabel={label} variant="ghost" size="sm"
      disabled={disabled} style={{ width: 30, height: 30, paddingHorizontal: 0 }} onPress={onPress}>
      <OcIcon name={icon} color="#f4f4f5" size={18} />
    </OcButton>
  );
  const divider = () => (
    <View style={{ width: hairline(), height: 20, backgroundColor: theme.color('border-default') }} />
  );
  const scaleK = () => zoom() / 100;
  const seek = (delta: number) => {
    if (!hits().length) return;
    const i = (active() + delta + hits().length) % hits().length;
    active.set(i);
    const hit = hits()[i]!;
    goPage(hit.pageIndex + 1);
    const r = hit.rect;
    const y = [r.y0, r.x0, pageH() - r.y1, pageW() - r.x1][rotation() / 90]!;
    pan.set({ x: 0, y: -Math.max(0, y * scaleK() - box().height / 3) });
  };
  const glyph = (pos: { x: number; y: number }, tolerance?: number) => {
    const x = (pos.x - sheetLeft()) / scaleK(), y = (pos.y - sheetTop(page())) / scaleK();
    const u = [x, y, pageW() - x, pageW() - y][rotation() / 90]!;
    const v = [y, pageH() - x, pageH() - y, x][rotation() / 90]!;
    return pdfGlyphAt(runs(), u, v, tolerance);
  };
  const drag = PanResponder.create({
    onStartShouldSetPanResponder: (e: GestureResponderEvent) => e.locationY >= 40,
    onPanResponderGrant: (e: GestureResponderEvent) => {
      lastPos = { x: e.locationX, y: e.locationY };
      const start = glyph(lastPos);
      selection.set({ start, end: start });
    },
    onPanResponderMove: (e: GestureResponderEvent) => {
      if (!lastPos) return;
      const pos = { x: e.locationX, y: e.locationY };
      if (selection().start >= 0) selection.set({ ...selection(), end: glyph(pos, Infinity) });
      else applyPan(pos.x - lastPos.x, pos.y - lastPos.y);
      lastPos = pos;
    },
    onPanResponderRelease: () => { lastPos = null; },
    onPanResponderTerminate: () => { lastPos = null; },
  });
  const highlight = (r: PdfPageTextRun, id: string, color: string) => <View testID={id}
    style={{ position: 'absolute', pointerEvents: 'none', backgroundColor: color,
      top: r.y * scaleK(), left: r.x * scaleK(), width: r.width * scaleK(), height: r.height * scaleK() }} />;
  const renderSheet = (n: number) => {
    const source = props.source;
    return <View testID={n === page() ? 'pdf-sheet' : 'pdf-sheet-' + n}
      style={{ position: 'absolute', left: sheetLeft(), top: sheetTop(n), width: sheetW(), height: sheetH(),
        backgroundColor: '#ffffff', boxShadow: theme.token('shadow-lg'), alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: pageW() * scaleK(), height: pageH() * scaleK(), flexShrink: 0,
        transform: [{ rotate: rotation() + 'deg' }] }}>
        {NativePage && <NativePage testID={'pdf-native-page-' + n} source={source} page={n} zoomPercent={zoom()} query={query()}
          style={{ flex: 1 }} onReady={e => {
            if (e.page !== n || source !== props.source || (e.source && e.source !== source)) return;
            const cache = new Map(pages());
            for (const key of cache.keys()) if (key < start() - 1 || key > end() + 1) cache.delete(key);
            cache.set(n, e.runs);
            pages.set(cache);
            if (n === page()) error.set(null);
          }} onFailed={e => {
            if (n === page() && source === props.source) error.set({ kind: classifyPdfError(e.message, e.code), message: e.message });
          }} />}
        {n === page() && selected().map((r, i) => highlight(r, 'pdf-selected-' + i, '#3478f655'))}
        {searchOpen() && !hits().length && n === page() && found().matches.map((m, i) =>
          highlight(m.rect, 'pdf-search-highlight-' + i, '#efb22488'))}
        {hits().map((hit, i) => hit.pageIndex === n - 1 && (hit.rects ?? [hit.rect]).map((r, j) =>
          highlight({ x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0, text: hit.text },
            'pdf-search-highlight-' + i + '-' + j, active() === i ? '#ff802388' : '#ffdc4077')))}
      </View>
    </View>;
  };

  return (
    <View testID={props.testID} accessibilityLabel={props.accessibilityLabel}
      style={[{ flex: 1, overflow: 'hidden' }, props.style]}>
      <View
        testID="pdf-bed"
        {...drag.panHandlers}
        focusable
        captureKeys={['pagedown', 'pageup', 'left', 'right', 'up', 'down', 'escape']}
        accessibilityLabel={t('editorUi.pdf.preview') + (props.fileName ? ': ' + props.fileName : '')}
        style={{
          flex: 1, overflow: 'hidden', position: 'relative',
          backgroundColor: '#323232',
        }}
        onLayout={(e) => box.set(e.bounds.size)}
        onKeyDown={handleBedKey}
        onWheel={(e) => {
          const unit = e.deltaMode === 'lines' ? 16 : 1;
          const dy = Math.max(-240, Math.min(240, e.delta.y * unit));
          if (e.modifiers.control) { setZoomPct(zoom() * Math.exp(-dy * 0.002)); return; }
          if (e.modifiers.shift) { applyPan(dy, 0); return; }
          applyPan(-e.delta.x * unit, -dy);
        }}
      >
        {visiblePages().map(renderSheet)}
        {drawer() && <Scroll testID="pdf-thumbnails" style={{ position: 'absolute', top: 40, bottom: 0, width: 144,
          backgroundColor: '#252525' }} contentStyle={{ padding: 12, gap: 8 }}>
          {Array.from({ length: Math.min(total(), 32) }, (_, i) => Math.max(1, Math.min(page() - 15, total() - 31)) + i)
            .map(n => <View onPress={() => goPage(n)} style={{ alignItems: 'center', gap: 4 }}>
              {NativePage && Math.abs(n - page()) <= 3 && <View style={{ width: 110, height: 110 * pageH() / pageW() }}>
                <NativePage source={props.source} page={n} zoomPercent={25} />
              </View>}
              <OcText color="#ffffff">{String(n)}</OcText>
            </View>)}
        </Scroll>}
        {effectiveError() && <PdfErrorStrip problem={effectiveError()!} source={props.source} ports={props.ports}
          onError={message => error.set({ kind: 'unknown', message })} />}
        {searchOpen() ? (
          <OcPanel
            testID="pdf-search-panel"
            tone="raised"
            padding="2"
            shadow="md"
            style={{
              position: 'absolute', top: 48, right: 16, flexDirection: 'row',
              alignItems: 'center', gap: theme.number('space-xs'),
            }}
          >
            <OcFieldInput
              testID="pdf-search-input"
              onKeyPress={e => { if (e.key === 'Escape') searchOpen.set(false); }}
              autoFocus
              placeholder={t('editorUi.pdf.search')}
              value={query()}
              size="sm"
              onChange={(value) => query.set(value)}
              onSubmit={() => seek(1)}
              style={{ width: 170 }}
            />
            <OcText testID="pdf-search-count" size="sm" numeric>{searchStatus()}</OcText>
            <OcButton testID="pdf-hit-prev" size="sm" label="↑" disabled={!hits().length} onPress={() => seek(-1)} />
            <OcButton testID="pdf-hit-next" size="sm" label="↓" disabled={!hits().length} onPress={() => seek(1)} />
            <OcButton
              testID="pdf-search-close"
              icon="mdiClose"
              iconOnly
              label={t('editorUi.pdf.closeSearch')}
              variant="ghost"
              size="sm"
              onPress={() => searchOpen.set(false)}
            />
          </OcPanel>
        ) : null}
        <View
          testID="pdf-toolbar"
          style={{
            position: 'absolute', top: 0, left: 0, right: 0, height: 40,
            flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
            paddingHorizontal: theme.number('space-xs'), paddingVertical: theme.number('space-2xs'),
            backgroundColor: '#3b3b3b',
            boxShadow: theme.token('shadow-lg'),
          }}
        >
          {action('pdf-drawer', 'mdiFormatListBulleted', t('editorUi.pdf.thumbnails'), () => drawer.set(!drawer()))}
          <View style={{ flex: 1 }} />
          {action('pdf-zoom-out', 'mdiMinus', t('editorUi.pdf.zoomOut'), () => setZoomPct(zoomPdfByStep(zoom(), -1)))}
          <OcButton testID="pdf-zoom-200" variant="ghost" size="sm" onPress={() => setZoomPct(zoom() === 200 ? 100 : 200)}>
            <OcText testID="pdf-zoom-label" size="sm" numeric color="#f4f4f5">{formatPdfZoom(zoom())}</OcText>
          </OcButton>
          {action('pdf-zoom-in', 'mdiPlus', t('editorUi.pdf.zoomIn'), () => setZoomPct(zoomPdfByStep(zoom(), 1)))}
          {divider()}
          {action('pdf-fit-width', 'mdiArrowExpandHorizontal', t('editorUi.pdf.width'), () => fitZoom('width'))}
          {action('pdf-fit-page', 'mdiFitToPageOutline', t('editorUi.pdf.fit'), () => fitZoom('page'))}
          {divider()}
          {action('pdf-prev', 'mdiChevronUp', t('editorUi.pdf.previous'), () => goPage(page() - 1), page() <= 1)}
          <OcFieldInput
            testID="pdf-page-input"
            accessibilityLabel={t('editorUi.pdf.page')}
            placeholder={String(page())}
            value={draft()}
            size="sm"
            onChange={(value) => draft.set(value)}
            onSubmit={(e) => jumpFromDraft(e.text)}
            style={{ width: 42, textAlign: 'center', backgroundColor: '#292929', color: '#ffffff' }}
          />
          <OcText testID="pdf-page-label" size="sm" numeric color="#f4f4f5">
            {String(page()) + ' / ' + String(total())}
          </OcText>
          {action('pdf-next', 'mdiChevronDown', t('editorUi.pdf.next'), () => goPage(page() + 1), page() >= total())}
          {divider()}
          {action('pdf-rotate', 'mdiRedoVariant', t('editorUi.pdf.rotate'),
            () => { rotation.set((rotation() + 90) % 360); goPage(page()); })}
          <View style={{ flex: 1 }} />
          {action('pdf-find', 'mdiMagnify', t('editorUi.pdf.search'), () => searchOpen.set(!searchOpen()))}
          {action('pdf-print', 'mdiPrinter', t('editorUi.pdf.print'), () => void props.ports.print?.(props.source), !props.ports.print)}
          {action('pdf-save-as', 'mdiContentSaveOutline', t('editorUi.pdf.saveAs'),
            () => void props.ports.saveAs?.(props.source), !props.ports.saveAs)}
        </View>
      </View>
    </View>
  );
}
