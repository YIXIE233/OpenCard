import { mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { UnsupportedFileEditor } from './UnsupportedFileEditor';
import type { UnsupportedFilePort } from './UnsupportedFileModel';

export function UnsupportedFileTestApp() {
  const calls = signal('none');
  const record = (entry: string) => calls.set(calls() === 'none' ? entry : calls() + ';' + entry);
  const port: UnsupportedFilePort = {
    readTextFile: async (path) => {
      record('read:' + path);
      if (path.includes('broken')) throw new Error('cannot read');
      return 'readonly content';
    },
    openWithDefaultApp: async (path) => {
      record('open:' + path);
    },
  };
  return (
    <ThemeProvider>
      <View style={{ flex: 1, minHeight: 0, gap: 8, padding: 12 }}>
        <OcText testID="calls">{calls()}</OcText>
        <View style={{ height: 260 }}>
          <UnsupportedFileEditor testID="ok-editor" path="assets/reference.bin"
            resourceRootPath="D:/project" port={port} />
        </View>
        <View style={{ height: 260 }}>
          <UnsupportedFileEditor testID="outside-editor" path="D:/outside/reference.bin" port={port} />
        </View>
        <View style={{ height: 260 }}>
          <UnsupportedFileEditor testID="broken-editor" path="assets/broken.bin"
            resourceRootPath="D:/project" port={port} />
        </View>
      </View>
    </ThemeProvider>
  );
}
mount(UnsupportedFileTestApp);
