import { mount, signal, View } from 'nsh';
import { OcText } from '../../components/base/OcText';
import { WorkspaceExplorer } from './WorkspaceExplorer';
import { FAKE_WORKSPACE_ROOT, createFakeWorkspacePorts } from './workspaceTestHarness';

function WorkspaceExplorerTestApp() {
  const fake = createFakeWorkspacePorts();
  const status = signal('');
  return (
    <View style={{ width: 480, height: 480 }}>
      <OcText testID="status">{status()}</OcText>
      <WorkspaceExplorer
        ports={fake.ports}
        rootPath={FAKE_WORKSPACE_ROOT}
        onOpenEntry={(path, resolution) => status.set('opened:' + path + ':' + resolution.editorId)}
        onOpenExternal={route => status.set('external:' + route.kind + ':' + route.path)}
        onError={message => status.set('error:' + message)}
      />
    </View>
  );
}

mount(WorkspaceExplorerTestApp);
