import { mount, signal, View } from 'nsh';
import { setLocale } from '../../foundation/i18n';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import { fileNameOf } from './ProjectIconModel';
import type {
  ProjectIcon,
  ProjectIconCatalogEntry,
  ProjectIconFilePort,
  ProjectIconRegistryPort,
  ProjectIconRegistrySessionPort,
  ProjectIconSeries,
} from './ProjectIconModel';
import { ProjectIconPreview } from './ProjectIconPreview';
import { ProjectIconRegistrationDialog } from './ProjectIconRegistrationDialog';
import { ProjectIconRegistryFileEditor } from './ProjectIconRegistryFileEditor';
import { ProjectIconRegistryWorkbench } from './ProjectIconRegistryWorkbench';
import { ProjectIconSetSettingsDialog } from './ProjectIconSetSettingsDialog';
import { ProjectIconSetWorkspace } from './ProjectIconSetWorkspace';

setLocale('en-US');

const CAT: ProjectIcon = {
  iconKey: 'cat', name: 'Cat', source: '.opencard/icons/animals/cat.png', tint: 'original',
};
const DOG: ProjectIcon = {
  iconKey: 'dog', name: 'Dog', source: '.opencard/icons/animals/dog.svg', tint: 'context',
};
const CROPPED: ProjectIcon = {
  iconKey: 'cropped-cat', name: 'Cropped cat', source: '.opencard/icons/animals/sheet.png',
  tint: 'original', crop: { x: 16, y: 0, w: 16, h: 16 },
};
const ANIMALS: ProjectIconSeries = { name: 'Animals', key: 'animals', icons: [CAT, DOG, CROPPED] };
const UI_SET: ProjectIconSeries = {
  name: 'Interface', key: 'ui',
  icons: [
    { iconKey: 'home', name: 'Home', source: '.opencard/icons/ui/home.svg', tint: 'context' },
    { iconKey: 'gear', name: 'Gear', source: '.opencard/icons/ui/gear.svg', tint: 'original' },
  ],
};
const VALID_CONTENT = JSON.stringify({ iconSeries: [ANIMALS] }, null, 2);

const FILE_SIZES: Record<string, { width: number; height: number }> = {
  'cat.png': { width: 16, height: 16 },
  'sheet.png': { width: 64, height: 128 },
};

function catalogEntries(series: readonly ProjectIconSeries[]): ProjectIconCatalogEntry[] {
  return series.flatMap(s => s.icons.map(icon => ({
    ...icon,
    seriesKey: s.key,
    src: 'asset:' + icon.source,
    fileSize: FILE_SIZES[fileNameOf(icon.source)] ?? { width: 32, height: 32 },
  })));
}

export function ProjectIconTestApp() {
  const panel = signal('settings');
  const logLines = signal<readonly string[]>([]);
  const settingsOpen = signal(false);
  const registerOpen = signal(false);
  const appendMode = signal(false);
  const contentText = signal(VALID_CONTENT);
  const lines: string[] = [];
  const log = (line: string) => { lines.push(line); logLines.set([...lines]); };

  const filePort: ProjectIconFilePort = {
    pickFiles: async () => ['/pics/cat.png', '/pics/Cat.png', '/pics/dog.svg'],
    pickFile: async () => '/pics/sheet.png',
    pickDirectory: async () => '/pics/pack',
    readDirectory: async path => (path.endsWith('empty') ? [] : [
      { name: 'a.png', isFile: true },
      { name: 'notes.txt', isFile: true },
      { name: 'sub', isFile: false },
    ]),
    loadRasterDimensions: async path => (path === '/pics/sheet.png' ? { width: 128, height: 64 } : null),
    resolveAssetSrc: path => 'asset:' + path,
  };

  const registryPort: ProjectIconRegistryPort = {
    resolveAssetSrc: source => 'asset:' + source,
    resolveProjectPath: relative => '/proj/' + relative,
    register: async (request, _append, progress) => {
      progress(request.icons.length, request.icons.length);
      return { protocol: 'icon-registry', version: 1, target: { kind: 'series-key', seriesIndex: 0, key: request.key } };
    },
    confirmAndRemoveSeries: async key => log('remove:' + key),
    catalogEntries,
  };

  const session: ProjectIconRegistrySessionPort = {
    get content() { return contentText(); },
    updateContent: text => { contentText.set(text); log('content:' + text.slice(0, 60)); },
    save: async () => { log('saved'); },
  };

  const panels = [
    ['settings', 'Settings'], ['register', 'Register'], ['workspace', 'Workspace'],
    ['preview', 'Preview'], ['workbench', 'Workbench'], ['editor', 'Editor'],
  ] as const;
  const croppedEntry: ProjectIconCatalogEntry = {
    ...CROPPED, seriesKey: 'animals', src: 'asset:sheet.png',
    fileSize: { width: 64, height: 128 },
  };

  return (
    <ThemeProvider>
      <View style={{ flex: 1, gap: 8, padding: 12 }}>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {panels.map(([key, label]) => (
            <OcButton size="sm" variant={panel() === key ? 'solid' : 'ghost'}
              label={label} onPress={() => panel.set(key)} />
          ))}
        </View>
        {panel() === 'settings' ? (
          <View style={{ gap: 8 }}>
            <OcButton label="Open settings" onPress={() => settingsOpen.set(true)} />
            <ProjectIconSetSettingsDialog open={settingsOpen()} name="Animals" seriesKey="animals"
              onClose={() => settingsOpen.set(false)}
              onSubmit={request => { log('settings-submit:' + request.name); settingsOpen.set(false); }} />
          </View>
        ) : null}
        {panel() === 'register' ? (
          <View style={{ gap: 8 }}>
            <OcButton label="Open registration" onPress={() => { appendMode.set(false); registerOpen.set(true); }} />
            <OcButton label="Open append" onPress={() => { appendMode.set(true); registerOpen.set(true); }} />
            <ProjectIconRegistrationDialog open={registerOpen()} filePort={filePort}
              series={[ANIMALS, UI_SET]} targetSeries={appendMode() ? ANIMALS : undefined}
              onClose={() => registerOpen.set(false)}
              onSubmit={request => { log('register:' + JSON.stringify(request)); registerOpen.set(false); }} />
          </View>
        ) : null}
        {panel() === 'workspace' ? (
          <ProjectIconSetWorkspace series={ANIMALS} entries={catalogEntries([ANIMALS])}
            selectedIconIndexes={[0]}
            onUpdateSeries={s => log('workspace-update:' + s.icons.map(i => i.iconKey).join(','))} />
        ) : null}
        {panel() === 'preview' ? (
          <View style={{ width: 264, height: 264 }}><ProjectIconPreview entry={croppedEntry} /></View>
        ) : null}
        {panel() === 'workbench' ? (
          <ProjectIconRegistryWorkbench series={[ANIMALS, UI_SET]}
            entries={catalogEntries([ANIMALS, UI_SET])}
            onUpdateSeries={list => log('workbench-update:' + list.map(s => s.key).join(','))}
            onKeyConflicts={c => { if (c.length > 0) log('conflicts:' + c.length); }} />
        ) : null}
        {panel() === 'editor' ? (
          <View style={{ flex: 1, gap: 8 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <OcButton size="sm" label="Broken content" onPress={() => contentText.set('not json')} />
              <OcButton size="sm" label="Valid content" onPress={() => contentText.set(VALID_CONTENT)} />
            </View>
            <ProjectIconRegistryFileEditor session={session} registryPort={registryPort}
              filePort={filePort} onCanSaveChange={v => log('can-save:' + v)} />
          </View>
        ) : null}
        <OcText testID="log" size="xs">{logLines().join('\n')}</OcText>
      </View>
    </ThemeProvider>
  );
}
mount(ProjectIconTestApp);
