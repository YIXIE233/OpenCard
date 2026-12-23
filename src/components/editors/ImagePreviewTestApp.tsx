import { mount, signal, View } from 'nsh';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import type { ImageViewState } from './ImageViewerModel';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { ImagePreviewEditor } from './ImagePreviewEditor';

export function ImagePreviewTestApp() {
  const open = signal(true);
  const last = signal<ImageViewState | undefined>(undefined);
  return (
    <ThemeProvider>
      <View style={{ flex: 1 }}>
        {open() && <ImagePreviewEditor
          src="fake://cat.png"
          initialView={last()}
          onViewChange={last.set}
          fileName="cat.png"
          naturalSize={{ width: 400, height: 300 }}
          metadata={{ format: 'PNG', sizeBytes: 12345 }}
        />}
        <OcButton label="Toggle" testID="toggle-visible" onPress={() => open.set(!open())} />
        <OcText testID="saved-view">{JSON.stringify(last() ?? {})}</OcText>
      </View>
    </ThemeProvider>
  );
}
mount(ImagePreviewTestApp);
