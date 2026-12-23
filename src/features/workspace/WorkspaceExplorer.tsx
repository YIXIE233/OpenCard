/**
 * WorkspaceExplorer: thin NSH view over WorkspaceExplorerController.
 * Directory paging, sorting, badges and all file operations live in the
 * controller/ports; this component only renders the OcTree projection and
 * forwards gestures (activate, rename, move, external drop) to it.
 */
import { signal, View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcFieldFrame } from '../../components/base/OcFieldFrame';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import type { OcViewProps } from '../../components/base/control';
import { OcTree } from '../../components/standard/OcTree';
import type { OcTreeApi } from '../../components/standard/OcTree';
import type { OcNodeCollection, OcNodeDropRule } from '../../components/standard/ocNode';
import { WorkspaceExplorerController } from './workspaceController';
import type { WorkspaceExplorerPorts } from './workspaceController';
import {
  WORKSPACE_ENTRY_CONFIRM_DELETE, WORKSPACE_ENTRY_OPEN_EXTERNAL,
  WORKSPACE_ENTRY_RENAME, WORKSPACE_ENTRY_REVEAL,
} from './workspaceTree';
import type { WorkspaceTreeLabels } from './workspaceTree';
import { getPathBasename } from './workspacePaths';
import type { WorkspaceEditorResolution } from './editorResolver';
import type { ExternalOpenRoute } from './externalOpen';

export interface WorkspaceExplorerProps extends OcViewProps {
  ports: WorkspaceExplorerPorts;
  rootPath: string;
  hideDotFiles?: boolean;
  countChildren?: boolean;
  labels?: WorkspaceTreeLabels;
  searchPlaceholder?: string;
  newFileLabel?: string;
  newFolderLabel?: string;
  refreshLabel?: string;
  onOpenEntry?: (path: string, resolution: WorkspaceEditorResolution) => void;
  onOpenExternal?: (route: ExternalOpenRoute) => void;
  onError?: (message: string) => void;
  onControllerReady?: (controller: WorkspaceExplorerController) => void;
}

const EMPTY_TREE: OcNodeCollection = {
  rootKeys: [] as readonly string[],
  items: new Map(),
  children: new Map(),
};

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function WorkspaceExplorer(props: WorkspaceExplorerProps) {
  const theme = useOcTheme();
  const controller = new WorkspaceExplorerController(props.ports, {
    rootPath: props.rootPath,
    hideDotFiles: props.hideDotFiles,
    countChildren: props.countChildren,
    labels: props.labels,
    onOpenEntry: props.onOpenEntry,
    onOpenExternal: props.onOpenExternal,
  });
  props.onControllerReady?.(controller);
  const treeData = signal(EMPTY_TREE);
  const selected = signal<readonly string[]>([]);
  const expanded = signal<readonly string[]>([]);
  const filter = signal('');
  let treeApi: OcTreeApi | null = null;

  const report = (error: unknown): void => { props.onError?.(errorText(error)); };
  const sync = (): void => {
    treeData.set(controller.buildTreeData().data);
    selected.set([...controller.selectedKeys]);
    expanded.set([...controller.expandedKeys]);
  };
  const run = (task: Promise<unknown>): void => {
    void task.then(sync).catch(error => { report(error); sync(); });
  };
  run(controller.loadRoot());

  const createAndRename = async (kind: 'file' | 'folder'): Promise<void> => {
    try {
      const directory = controller.selectedDirectory();
      const created = kind === 'file'
        ? await controller.createFileWithAvailableName(directory)
        : await controller.createFolderWithAvailableName(directory);
      controller.setSelectedKeys([created]);
      if (directory !== controller.rootPath) await controller.ensureExpanded(directory);
      sync();
      treeApi?.beginRename(created);
    } catch (error) {
      report(error);
      sync();
    }
  };

  const dropRule: OcNodeDropRule = move => {
    const plan = controller.planInternalMove(move.keys, {
      targetKey: move.targetKey, position: move.position,
    });
    if (typeof plan === 'string') return { denied: 'Cannot move here (' + plan + ')' };
    return {
      label: 'Move to ' + getPathBasename(plan.directory),
      landing: { targetKey: move.targetKey, position: move.position },
    };
  };

  return (
    <View
      ref={props.ref}
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
      style={[{
        flexDirection: 'column', minHeight: 0, minWidth: 0,
        gap: theme.number('space-2xs'),
      }, props.style]}
    >
      <View
        style={{
          flexDirection: 'row', alignItems: 'center', minWidth: 0,
          gap: theme.number('space-xs'), padding: theme.number('space-2xs'),
        }}
      >
        <View style={{ flex: 1, minWidth: 96 }}>
          <OcFieldFrame>
            <OcFieldInput
              variant="plain"
              fullWidth
              value={filter()}
              placeholder={props.searchPlaceholder ?? 'Search files'}
              onChange={value => filter.set(value)}
            />
          </OcFieldFrame>
        </View>
        <OcButton
          label={props.newFileLabel ?? 'New File'}
          icon="mdiFilePlusOutline"
          size="sm"
          onPress={() => { void createAndRename('file'); }}
        />
        <OcButton
          label={props.newFolderLabel ?? 'New Folder'}
          icon="mdiFolderPlusOutline"
          size="sm"
          onPress={() => { void createAndRename('folder'); }}
        />
        <OcButton
          label={props.refreshLabel ?? 'Refresh'}
          icon="mdiRefresh"
          size="sm"
          iconOnly
          onPress={() => run(controller.refreshAllLoaded())}
        />
      </View>
      <OcTree
        testID="workspace-tree"
        fill
        virtualized
        selectionMode="multiple"
        activationMode="double-click"
        scrollToSelection
        externalDrop
        data={treeData()}
        selectedKeys={selected()}
        expandedKeys={expanded()}
        filter={filter()}
        dropRule={dropRule}
        registerApi={api => { treeApi = api; }}
        onSelectionChange={event => {
          controller.setSelectedKeys(event.selectedKeys);
          selected.set([...event.selectedKeys]);
        }}
        onExpansionSync={event => {
          controller.setExpandedKeys(event.expandedKeys);
          expanded.set([...event.expandedKeys]);
        }}
        onExpansionChange={event => {
          if (event.expanded) {
            expanded.set([...new Set([...expanded(), event.key])]);
            run(controller.ensureExpanded(event.key));
          } else {
            controller.expandedKeys.delete(event.key);
            expanded.set(expanded().filter(k => k !== event.key));
          }
        }}
        onNodeActivate={event => run(controller.openEntry(event.key))}
        onAction={event => {
          if (event.actionKey === WORKSPACE_ENTRY_RENAME) {
            treeApi?.beginRename(event.key);
          } else if (event.actionKey === WORKSPACE_ENTRY_REVEAL) {
            run(controller.revealEntry(event.key));
          } else if (event.actionKey === WORKSPACE_ENTRY_OPEN_EXTERNAL) {
            run(controller.openWithDefaultAppEntry(event.key));
          } else if (event.actionKey === WORKSPACE_ENTRY_CONFIRM_DELETE) {
            const current = selected();
            const targets = current.includes(event.key) && current.length > 1
              ? [...current]
              : [event.key];
            run(controller.trashEntries(targets));
          }
        }}
        onRenameCommit={event => {
          run(controller.renameEntry(event.key, event.name).then(created => {
            controller.setSelectedKeys([created]);
          }));
        }}
        onMove={event => {
          const landing = { targetKey: event.targetKey, position: event.position };
          const plan = controller.planInternalMove(event.keys, landing);
          if (typeof plan === 'string') report(new Error('Move refused: ' + plan));
          else run(controller.moveEntries(plan));
        }}
        onExternalDrop={event => run(controller.importExternalFiles(
          event.payload,
          { targetKey: event.targetKey, position: event.position },
        ))}
        onClearFilter={() => filter.set('')}
      />
    </View>
  );
}
