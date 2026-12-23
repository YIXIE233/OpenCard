import { mount, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { ImagePreviewEditor } from './ImagePreviewEditor';

export function ImagePreviewTestApp() {
  return (
    <ThemeProvider>
      <View style={{ flex: 1 }}>
        <ImagePreviewEditor
          src="fake://cat.png"
          fileName="cat.png"
          naturalSize={{ width: 400, height: 300 }}
          metadata={{ format: 'PNG', sizeBytes: 12345 }}
        />
      </View>
    </ThemeProvider>
  );
}
mount(ImagePreviewTestApp);
