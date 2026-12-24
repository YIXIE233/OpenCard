import { mount, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';
import type { ProjectTemplateHost } from './host';
import { NewProjectDialog } from './NewProjectDialog';
import type { ProjectTemplate } from './projectTemplate';
import { BUILTIN_TEMPLATES } from './templateCatalog';

const userTemplate: ProjectTemplate = {
  schemaVersion: 1,
  id: 'mine',
  name: 'My Deck',
  description: 'Custom deck',
  entry: 'Main.ocdocument',
  key: 'user:mine',
  source: 'user',
  rootPath: '/templates/mine',
  contentPath: '/templates/mine',
  coverPaths: [],
};

function TemplatesTestApp() {
  const open = signal(false);
  const selected = signal<string | null>('builtin:standard');
  const templates = signal<ProjectTemplate[]>([...BUILTIN_TEMPLATES, userTemplate]);
  const log = signal('');
  const createdFrom = signal('');
  const host: ProjectTemplateHost = {
    loadCatalog: async () => ({ templates: templates(), warnings: [] }),
    pickParentDirectory: async () => 'D:/Projects',
    pickTemplatePackage: async () => '/picked/box.octemplate',
    importTemplate: async () => userTemplate,
    packages: () => [{ key: 'starter', name: 'Starter Icons' }],
    createProject: async request => {
      if (request.projectName === 'Force failure') throw new Error('creation failed');
      createdFrom.set([request.template.key, ...(request.resourcePackageKeys ?? [])].join(','));
      return { path: request.parentPath + '/' + request.projectName, entry: request.template.entry };
    },
    deleteTemplate: async template => {
      templates.set(templates().filter(item => item.key !== template.key));
      log.set('deleted:' + template.key);
    },
    inspectProject: async sourcePath => ({
      sourcePath, suggestedName: 'My Project', entries: ['Card 1.ocdocument'],
      entryNames: {}, coverCandidates: ['cover.png'],
    }),
    pickExportPath: async fileName => '/out/' + fileName,
    exportTemplate: async request => request.outputPath,
  };
  return <ThemeProvider reduceMotion>
    <View style={{ padding: 16, gap: 12, width: 720 }}>
      <OcButton label="Open new project" onPress={() => open.set(true)} />
      <OcText testID="selected">{selected() ?? ''}</OcText>
      <OcText testID="log">{log()}</OcText>
      <OcText testID="created-from">{createdFrom()}</OcText>
      <NewProjectDialog
        open={open()}
        host={host}
        templates={templates()}
        selectedKey={selected()}
        initialParentPath="D:/Projects"
        onSelectTemplate={key => selected.set(key)}
        onTemplateDeleted={() => selected.set('builtin:standard')}
        onCreated={project => {
          if (project.path.endsWith('/Fail activation')) return false;
          log.set('created:' + project.path);
          return true;
        }}
        onError={(message, detail) => log.set('error:' + message + ':' + detail)}
        onRequestClose={() => open.set(false)}
      />
    </View>
  </ThemeProvider>;
}
mount(TemplatesTestApp);
