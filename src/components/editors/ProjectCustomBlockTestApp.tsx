import { mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { ProjectCustomBlockRegistryFileEditor } from './ProjectCustomBlockRegistryFileEditor';
import type { ProjectCustomBlockIntent } from './ProjectCustomBlockModel';

const DOCUMENT = { collections: [
  { key: 'ui', name: 'UI Kit', blocks: [
    { key: 'button', source: 'blocks/ui/button.ocblock' },
    { key: 'panel', source: 'blocks/ui/panel.ocblock' }] },
] };
function intentText(intent: ProjectCustomBlockIntent): string {
  if (intent.type === 'submit-collection-settings') {
    return 'intent:submit-collection-settings:' + intent.request.key;
  }
  return 'intent:' + intent.type;
}
export function ProjectCustomBlockTestApp() {
  const lastIntent = signal('');
  return (
    <ThemeProvider>
      <View style={{ flex: 1 }}>
        <OcText testID="custom-block-intent">{lastIntent() || 'intent:none'}</OcText>
        <ProjectCustomBlockRegistryFileEditor
          document={DOCUMENT}
          onIntent={intent => lastIntent.set(intentText(intent))}
          onPickCollectionFiles={() => ['blocks/widgets/card.ocblock']}
          renderPreview={selection => (
            <OcText>{'Preview ' + (selection?.entry?.key ?? 'none')}</OcText>
          )}
          renderInspector={selection => (
            <OcText>{'Inspector ' + (selection?.entry?.key ?? 'none')}</OcText>
          )}
        />
      </View>
    </ThemeProvider>
  );
}
mount(ProjectCustomBlockTestApp);
