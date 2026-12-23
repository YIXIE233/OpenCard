import { effect, mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { PdfPreviewEditor } from './PdfPreviewEditor';
import type { PdfNativePageProps, PdfViewerPorts } from './PdfViewerModel';

function FakeCorruptPage(props: PdfNativePageProps) {
  effect(() => {
    const page = props.page;
    const zoomPercent = props.zoomPercent;
    void zoomPercent;
    queueMicrotask(() => props.onFailed?.({ page, message: 'Encrypted PDF: password required (20 0 obj)' }));
  });
  return <View testID="pdf-fake-page" style={{ flex: 1, backgroundColor: '#ffffff' }} />;
}

export function PdfCorruptTestApp() {
  const opened = signal(false);
  const ports: PdfViewerPorts = {
    PdfPage: FakeCorruptPage,
    loadDocument: async () => ({ pageCount: 3, pageWidthPt: 600, pageHeightPt: 800 }),
    openWithSystem: () => { opened.set(true); },
  };
  return (
    <ThemeProvider>
      <View style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
          <PdfPreviewEditor source="fake://locked.pdf" fileName="locked.pdf" ports={ports} />
        </View>
        <OcText testID="pdf-system-opened">{opened() ? 'opened' : ''}</OcText>
      </View>
    </ThemeProvider>
  );
}
mount(PdfCorruptTestApp);
