import { effect, mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { PdfPreviewEditor } from './PdfPreviewEditor';
import type { PdfNativePageProps, PdfViewerPorts } from './PdfViewerModel';

function FakePdfPage(props: PdfNativePageProps) {
  effect(() => {
    const page = props.page;
    const zoomPercent = props.zoomPercent;
    void zoomPercent;
    const runs = page === 1 ? [
      { text: 'The atlas of tides ', x: 40, y: 60, width: 220, height: 16 },
      { text: 'atlas 潮汐图谱', x: 40, y: 90, width: 180, height: 16 },
    ] : page === 2 ? [] : [{ text: 'End of the atlas', x: 40, y: 60, width: 160, height: 16 }];
    queueMicrotask(() => props.onReady?.({ page, text: runs.map((r) => r.text).join(''), runs }));
  });
  return (
    <View
      testID="pdf-fake-page"
      style={{ flex: 1, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' }}
    >
      <OcText size="sm" tone="muted">{'page ' + String(props.page)}</OcText>
    </View>
  );
}

export function PdfPreviewTestApp() {
  const opened = signal(false);
  const ports: PdfViewerPorts = {
    PdfPage: FakePdfPage,
    loadDocument: async () => ({ pageCount: 3, pageWidthPt: 600, pageHeightPt: 800 }),
    openWithSystem: () => { opened.set(true); },
  };
  return (
    <ThemeProvider>
      <View style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
          <PdfPreviewEditor source="fake://doc.pdf" fileName="doc.pdf" ports={ports} initialZoom={100} />
        </View>
        <OcText testID="pdf-system-opened">{opened() ? 'opened' : ''}</OcText>
      </View>
    </ThemeProvider>
  );
}
mount(PdfPreviewTestApp);
