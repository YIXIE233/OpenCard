import { mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { ProjectConfigEditor } from './ProjectConfigEditor';
import type { ProjectConfigIntent, ProjectConfigProjection } from './ProjectConfigModel';

export function ProjectConfigEditorTestApp() {
  const rev = signal(0);
  const lastIntent = signal('');
  const projection = signal<ProjectConfigProjection>({
    rev: 'r0',
    cover: 'images/cover.png',
    name: 'Demo',
    description: '',
    version: '1.0.0',
    author: '',
    openCardVersion: '',
    defaultDpi: null,
    remoteResources: { mode: 'deny' },
  });
  const update = (patch: Partial<ProjectConfigProjection>) => {
    rev.set(rev() + 1);
    projection.set({ ...projection(), ...patch, rev: 'r' + rev() });
  };
  const applyIntent = (intent: ProjectConfigIntent) => {
    lastIntent.set(JSON.stringify(intent));
    switch (intent.type) {
      case 'set-field': update({ [intent.field]: intent.value }); break;
      case 'set-cover': update({ cover: intent.relativePath }); break;
      case 'pick-cover': break;
      case 'set-default-dpi': update({ defaultDpi: intent.dpi }); break;
      case 'set-remote-mode': update({
        remoteResources: intent.mode === 'allowlist'
          ? { mode: 'allowlist', allowedHosts: [] }
          : { mode: intent.mode },
      }); break;
      case 'set-remote-hosts': update({
        remoteResources: { mode: 'allowlist', allowedHosts: intent.hosts },
      }); break;
    }
  };
  return (
    <ThemeProvider>
      <View style={{ flex: 1, minHeight: 0 }}>
        <ProjectConfigEditor projection={projection()} onIntent={applyIntent} />
        <OcText testID="last-intent">{lastIntent()}</OcText>
      </View>
    </ThemeProvider>
  );
}
mount(ProjectConfigEditorTestApp);
