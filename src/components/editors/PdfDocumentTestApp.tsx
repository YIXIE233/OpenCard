import { effect, mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { PdfPreviewEditor } from './PdfPreviewEditor';
import type { PdfNativePageProps, PdfViewerPorts } from './PdfViewerModel';

function Sheet(props: PdfNativePageProps) {
  effect(() => {
    const page = props.page;
    const runs = [
      { text: '甲', x: 270, y: 260, width: 80, height: 54 },
      { text: '\n', x: 0, y: 0, width: 0, height: 0 },
      { text: '乙', x: 270, y: 330, width: 80, height: 26 },
    ];
    queueMicrotask(() => props.onReady?.({ page, text: '甲\n乙', runs }));
  });
  return <View testID={'sheet-' + props.page} style={{ flex: 1 }} />;
}

function PdfDocumentTestApp() {
  const copied = signal('');
  const action = signal('');
  const ports: PdfViewerPorts = {
    PdfPage: Sheet,
    loadDocument: async () => ({ pageCount: 5, pageWidthPt: 600, pageHeightPt: 800 }),
    searchDocument: async (_source, needle) => needle === 'needle' ? [2, 4].map(pageIndex => ({
      pageIndex, text: needle, rect: { x0: 40, x1: 80, y0: 30, y1: 50 },
    })) : [],
    copyText: text => copied.set(text.replace('\n', '/')),
    print: () => action.set('print'),
    saveAs: () => action.set('save'),
  };
  return <ThemeProvider>
    <View style={{ flex: 1 }}>
      <PdfPreviewEditor source="file.pdf" ports={ports} initialZoom={100} />
      <OcText testID="copied">{copied()}</OcText>
      <OcText testID="action">{action()}</OcText>
    </View>
  </ThemeProvider>;
}
mount(PdfDocumentTestApp);
