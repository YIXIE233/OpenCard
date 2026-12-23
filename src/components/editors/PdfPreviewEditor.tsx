/**
 * Native NSH PDF preview editor (hayro raster via PdfViewerPorts).
 *
 * Thin view shell per FINAL_ARCHITECTURE section 2.2: pixels stay in the
 * native host, search/highlight run over reported glyph-run boxes, and all
 * intents (page, zoom, pan, search) are plain signals/callbacks here.
 * Zoom range 25..400 percent; Ctrl+F searches the current page only.
 */
import { cleanup, computed, effect, keymap, signal, untracked, View } from 'nsh';
import type { KeyEvent } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import { OcButton } from '../base/OcButton';
import type { OcViewProps } from '../base/control';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcPanel } from '../base/OcPanel';
import { OcText } from '../base/OcText';
import {
  clampPdfPage, clampPdfPan, clampPdfZoom, classifyPdfError, fitPdfZoom, formatPdfZoom, parsePdfPageInput,
  searchPdfPage, zoomPdfByStep,
  PDF_DEFAULT_PAGE_HEIGHT_PT, PDF_DEFAULT_PAGE_WIDTH_PT,
} from './PdfViewerModel';
import type {
  PdfPageTextRun, PdfViewerErrorKind, PdfViewerPorts,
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
  const runs = signal<readonly PdfPageTextRun[]>([]);
  const error = signal<PdfErrorState | null>(null);
  const searchOpen = signal(false);
  const query = signal('');
  let lastPos: { x: number; y: number } | null = null;
  let loadGeneration = 0;
  let previousSource = props.source;

  const sheetW = () => (pageW() * zoom()) / 100;
  const sheetH = () => (pageH() * zoom()) / 100;
  const panBounds = () => ({
    sheetWidth: sheetW(), sheetHeight: sheetH(),
    viewportWidth: box().width, viewportHeight: box().height,
  });
  const sheetLeft = () => Math.round((box().width - sheetW()) / 2 + pan().x);
  const sheetTop = () => Math.round(Math.max(12, (box().height - sheetH()) / 2) + pan().y);
  const clearPageText = () => runs.set([]);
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
    pan.set(clampPdfPan({ x: pan().x + dx, y: pan().y + dy }, panBounds()));
  };
  const fitZoom = (mode: 'width' | 'page') => setZoomPct(fitPdfZoom({
    mode, viewportWidth: box().width, viewportHeight: box().height,
    pageWidthPt: pageW(), pageHeightPt: pageH(),
  }));
  const searchStatus = () => {
    const result = found();
    if (!result.hasText) return t('editorUi.pdf.noText');
    if (!query().trim()) return t('editorUi.pdf.prompt');
    return t('editorUi.pdf.matches', { count: result.count });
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
    }).catch((cause: unknown) => {
      if (generation !== loadGeneration) return;
      const message = cause instanceof Error ? cause.message : String(cause);
      error.set({ kind: classifyPdfError(message), message });
    });
    return () => { loadGeneration++; };
  });
  effect(() => { props.onPageChange?.(page()); });
  effect(() => { props.onZoomChange?.(zoom()); });

  cleanup(keymap.bind('mod+f', () => searchOpen.set(true)));
  cleanup(keymap.bind('escape', () => searchOpen.set(false), { when: 'always' }));

  const handleBedKey = (e: KeyEvent) => {
    if (e.key === 'PageDown') goPage(page() + 1);
    else if (e.key === 'PageUp') goPage(page() - 1);
    else if (e.key === 'ArrowLeft') applyPan(-40, 0);
    else if (e.key === 'ArrowRight') applyPan(40, 0);
    else if (e.key === 'ArrowUp') applyPan(0, -40);
    else if (e.key === 'ArrowDown') applyPan(0, 40);
    else if (e.key === 'Escape') searchOpen.set(false);
  };
  const pillButton = (testID: string, label: string, onPress: () => void, disabled = false) => (
    <OcButton testID={testID} accessibilityLabel={label} variant="ghost" size="sm" radius="full"
      disabled={disabled} onPress={onPress}>
      <OcText size="sm" color="#f4f4f5">{label}</OcText>
    </OcButton>
  );
  const divider = () => (
    <View style={{ width: hairline(), height: 20, backgroundColor: theme.color('border-default') }} />
  );
  const scaleK = () => zoom() / 100;

  return (
    <View testID={props.testID} accessibilityLabel={props.accessibilityLabel}
      style={[{ flex: 1, overflow: 'hidden' }, props.style]}>
      <View
        testID="pdf-bed"
        focusable
        captureKeys={['pagedown', 'pageup', 'left', 'right', 'up', 'down', 'escape']}
        accessibilityLabel={t('editorUi.pdf.preview') + (props.fileName ? ': ' + props.fileName : '')}
        style={{
          flex: 1, overflow: 'hidden', position: 'relative',
          backgroundColor: theme.color('bg-base'),
        }}
        onLayout={(e) => box.set(e.bounds.size)}
        onKeyDown={handleBedKey}
        onPressDown={(e) => { lastPos = e.position; }}
        onMouseMove={(e) => {
          if (e.pressedButton !== 'left' || !lastPos) return;
          applyPan(e.position.x - lastPos.x, e.position.y - lastPos.y);
          lastPos = e.position;
        }}
        onWheel={(e) => {
          const unit = e.deltaMode === 'lines' ? 30 : 1;
          const dy = e.delta.y * unit;
          if (e.modifiers.control) { setZoomPct(zoom() * Math.exp(-dy * 0.002)); return; }
          if (e.modifiers.shift) { applyPan(dy, 0); return; }
          const maxY = Math.max(0, panBounds().sheetHeight - box().height + 100);
          if (dy > 0 && pan().y <= -maxY && page() < total()) goPage(page() + 1);
          else if (dy < 0 && pan().y >= 0 && page() > 1) goPage(page() - 1, true);
          else applyPan(-e.delta.x * unit, -dy);
        }}
      >
        <View
          testID="pdf-sheet"
          style={{
            position: 'absolute', left: sheetLeft(), top: sheetTop(),
            width: sheetW(), height: sheetH(), backgroundColor: '#ffffff',
            boxShadow: theme.token('shadow-lg'),
          }}
        >
          {NativePage ? (
            <NativePage
              testID="pdf-native-page"
              source={props.source}
              page={page()}
              zoomPercent={zoom()}
              style={{ flex: 1 }}
              query={query()} onReady={(e) => {
                if (e.page !== page() || (e.source && e.source !== props.source)) return;
                if (e.widthPt && e.widthPt > 0) pageW.set(e.widthPt);
                if (e.heightPt && e.heightPt > 0) pageH.set(e.heightPt);
                runs.set(e.runs);
                error.set(null);
              }}
              onFailed={(e) => {
                if ((e.page && e.page !== page()) || (e.source && e.source !== props.source)) return;
                clearPageText();
                error.set({ kind: classifyPdfError(e.message, e.code), message: e.message });
              }}
            />
          ) : null}
          {searchOpen() ? found().matches.map((match, index) => (
            <View
              testID={'pdf-search-highlight-' + String(index)}
              style={{
                position: 'absolute', pointerEvents: 'none',
                left: match.rect.x * scaleK(), top: match.rect.y * scaleK(),
                width: Math.max(2, match.rect.width * scaleK()),
                height: Math.max(2, match.rect.height * scaleK()),
                borderRadius: 2, backgroundColor: theme.color('accent', 0.35),
              }}
            />
          )) : null}
        </View>
        {effectiveError() ? (
          <View
            testID="pdf-error-strip"
            style={{
              position: 'absolute', top: 12, alignSelf: 'center',
              flexDirection: 'row', alignItems: 'center', gap: theme.number('space-sm'),
              paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-xs'),
              borderRadius: theme.number('radius-control'), borderWidth: hairline(),
              borderColor: theme.color('border-default'), backgroundColor: theme.color('bg-raised'),
              boxShadow: theme.token('shadow-md'),
            }}
          >
            <OcText testID="pdf-error" size="sm" tone="danger">
              {t('editorUi.pdf.' + effectiveError()!.kind) + (effectiveError()!.message ? ': ' + effectiveError()!.message : '')}
            </OcText>
            {props.ports.openWithSystem ? (
              <OcButton
                testID="pdf-open-system"
                label={t('unsupportedFile.openWithSystem')}
                variant="soft"
                size="sm"
                onPress={async () => {
                  const source = props.source;
                  try { await props.ports.openWithSystem?.(source); }
                  catch (cause) {
                    if (props.source === source) error.set({ kind: 'unknown', message: String(cause) });
                  }
                }}
              />
            ) : null}
          </View>
        ) : null}
        {searchOpen() ? (
          <OcPanel
            testID="pdf-search-panel"
            tone="raised"
            padding="2"
            shadow="md"
            style={{
              position: 'absolute', top: 12, right: 16, flexDirection: 'row',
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
              style={{ width: 170 }}
            />
            <OcText testID="pdf-search-count" size="sm" numeric>{searchStatus()}</OcText>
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
            position: 'absolute', bottom: 16, alignSelf: 'center',
            flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
            paddingHorizontal: theme.number('space-xs'), paddingVertical: theme.number('space-2xs'),
            borderRadius: theme.number('radius-pill'), borderWidth: hairline(),
            borderColor: '#50535b', backgroundColor: '#25272ef5',
            boxShadow: theme.token('shadow-lg'),
          }}
        >
          {pillButton('pdf-prev', '<', () => goPage(page() - 1), page() <= 1)}
          <OcFieldInput
            testID="pdf-page-input"
            placeholder={t('editorUi.pdf.page')}
            value={draft()}
            size="sm"
            onChange={(value) => draft.set(value)}
            onSubmit={(e) => jumpFromDraft(e.text)}
            style={{ width: 52, textAlign: 'center' }}
          />
          <OcText testID="pdf-page-label" size="sm" numeric color="#f4f4f5">
            {String(page()) + ' / ' + String(total())}
          </OcText>
          {pillButton('pdf-next', '>', () => goPage(page() + 1), page() >= total())}
          {divider()}
          {pillButton('pdf-zoom-out', '-', () => setZoomPct(zoomPdfByStep(zoom(), -1)))}
          <OcText testID="pdf-zoom-label" size="sm" numeric color="#f4f4f5" style={{ width: 48, textAlign: 'center' }}>
            {formatPdfZoom(zoom())}
          </OcText>
          {pillButton('pdf-zoom-in', '+', () => setZoomPct(zoomPdfByStep(zoom(), 1)))}
          {divider()}
          {pillButton('pdf-fit-width', t('editorUi.pdf.width'), () => fitZoom('width'))}
          {pillButton('pdf-fit-page', t('editorUi.pdf.fit'), () => fitZoom('page'))}
          {pillButton('pdf-zoom-200', '200%', () => setZoomPct(200))}
          {divider()}
          {pillButton('pdf-find', t('editorUi.code.find'), () => searchOpen.set(!searchOpen()))}
        </View>
      </View>
    </View>
  );
}
