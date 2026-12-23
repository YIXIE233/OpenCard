import { mount, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { ImagePreviewEditor } from './ImagePreviewEditor';

export function ImageDiffTestApp() {
  return (
    <ThemeProvider>
      <View style={{ flex: 1 }}>
        <ImagePreviewEditor
          fileName="compare.png"
          before={{ src: 'fake://before.png', label: 'Before', naturalSize: { width: 400, height: 300 } }}
          after={{ src: 'fake://after.png', label: 'After', naturalSize: { width: 400, height: 300 } }}
          defaultDiffMode="side-by-side"
        />
      </View>
    </ThemeProvider>
  );
}
mount(ImageDiffTestApp);
