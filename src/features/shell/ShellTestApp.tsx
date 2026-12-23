import { host, mount, signal, View } from 'nsh';
import { OcText } from '../../components';
import type { OcNodeCollection } from '../../components';
import { createAppStateStore } from '../app-state';
import type { EditorTab } from '../app-state';
import { createShellController } from './controller';
import { OpenCardShell } from './OpenCardShell';
import type { EditorSlot } from './ports';
import cover from '../../../assets/opencard-logo.png';

function exampleTab(id: string): EditorTab {
  return { id, path: 'cards/' + id + '.ocdocument', title: id + '.ocdocument', editorId: 'card-designer' };
}
function TestEditor(props: EditorSlot) {
  return <View style={{ flex: 1 }}>
    <OcText testID={'active:' + props.pane}>{props.tab.id}</OcText>
  </View>;
}
function TestShell() {
  const store = createAppStateStore(undefined, { settings: {
    language: 'en-US', seenReleaseNotesVersion: host.params.unseen ? '' : '0.5.0',
  } });
  store.openProject('C:/Cards', { cover: cover.url });
  if (host.params.testReset) store.updateWorkspace(ws => ({ ...ws, expandedDirectories: ['cards', 'cards/art'] }));
  for (const id of ['One', 'Two']) store.tabs({ kind: 'open', tab: exampleTab(id) });
  store.closeProject();
  const dirty = signal(true);
  const resets = signal(0);
  const adapted = signal('');
  const tree: OcNodeCollection = {
    rootKeys: ['Three'], items: new Map([['Three', { label: 'Three.ocdocument' }]]), children: new Map(),
  };
  const shell = createShellController({
    store,
    bridge: {
      settings: {
        onResetProjectWorkspace: host.params.adaptOnly ? undefined : () => resets.update(n => n + 1),
        onAdaptProject: host.params.adaptOnly ? () => adapted.set(store.project()) : undefined,
        onClearCache: () => {},
      },
      chooseFolder: () => 'C:/Cards',
      openExternal: uris => ({ tabs: uris.map(uri => exampleTab(uri.split('/').pop()!)) }),
      workspace: {
        exportPage: () => <View testID="profile-manager" style={{ flex: 1 }}><OcText>Profiles</OcText></View>,
        files: () => tree, branch: () => 'main',
        gitStatus: () => new Map([['Three', 'M']]),
        session: id => ({ rev: '1', dirty: id === 'Two' && dirty(), line: 3, column: 7 }),
        editorCommand(action, tab) {
          if (tab.id === 'Two' && (action === 'save' || action === 'discard')) dirty.set(false);
          return true;
        },
        openFile: id => exampleTab(id ?? 'Three'),
      },
      editors: { 'card-designer': TestEditor },
    },
  });
  const value = () => store.state().settings;
  return <View style={{ flex: 1 }}>
    <OpenCardShell controller={shell} autoTutorial={false} reduceMotion />
    {host.params.adaptOnly && <OcText testID="adapt-result">{adapted()}</OcText>}
    {host.params.testReset && <OcText testID="reset-result">{resets() + ':' + store.workspace().expandedDirectories.join(',')}</OcText>}
    <OcText testID="release-seen">{value().seenReleaseNotesVersion}</OcText>
    <OcText testID="applied-settings">{[
      value().overrides['--oc-accent'], value().overrides['--oc-bg-base'], value().overrides['--oc-fg-default'], value().speed,
    ].join('/')}</OcText>
  </View>;
}
mount(TestShell);
