import { mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { ProjectFontRegistryFileEditor } from './ProjectFontRegistryFileEditor';
import type { ProjectFontRegistryIntent } from './ProjectFontRegistryModel';

const DOCUMENT = {
  families: [
    { key: 'demo', name: 'Demo', files: { normal: { upright: 'fonts/demo-regular.ttf' },
      bold: { upright: 'fonts/demo-bold.ttf' } } },
    { key: 'alt', name: 'Alt', files: { normal: { upright: 'fonts/alt-regular.ttf' } } },
  ],
  compositions: [
    { key: 'duo', name: 'Duo', members: [{ fontKey: 'demo' }, { fontKey: 'alt' }] },
  ],
};
function intentText(intent: ProjectFontRegistryIntent): string {
  if (intent.type === 'submit-registration') {
    return 'intent:submit-registration:' + intent.request.families.map(f => f.key).join(',');
  }
  if (intent.type === 'submit-composition') {
    return 'intent:submit-composition:' + intent.request.key + ':'
      + intent.request.members.map(m => m.fontKey).join(',');
  }
  return 'intent:' + intent.type;
}
export function ProjectFontRegistryTestApp() {
  const lastIntent = signal('');
  return (
    <ThemeProvider>
      <View style={{ flex: 1 }}>
        <OcText testID="font-intent">{lastIntent() || 'intent:none'}</OcText>
        <ProjectFontRegistryFileEditor
          document={DOCUMENT}
          onIntent={intent => lastIntent.set(intentText(intent))}
          onPickFiles={() => [
            { slotKey: 'normal.upright', sourcePath: 'fonts/Demo-Regular.ttf' },
            { slotKey: 'bold.upright', sourcePath: 'fonts/Demo-Bold.ttf' },
          ]}
          renderSpecimen={selection => (
            <OcText>{'Specimen ' + (selection?.key ?? 'none')}</OcText>
          )}
          renderInspector={selection => (
            <OcText>{'Inspector ' + (selection?.key ?? 'none')}</OcText>
          )}
        />
      </View>
    </ThemeProvider>
  );
}
mount(ProjectFontRegistryTestApp);
