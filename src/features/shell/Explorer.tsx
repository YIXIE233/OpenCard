import { computed, signal, View } from 'nsh';
import { OcActionBar, OcButton, OcFieldInput, OcText, OcTree } from '../../components';
import type { OcNode, OcNodeCollection } from '../../components';
import { t } from '../../foundation';
import { useOcTheme } from '../../theme';
import type { FrameProps } from './WorkbenchLayout';
import type { FileAction, WorkspaceFileAction } from './ports';
import {
  relativeWorkspacePath, resolveWorkspacePath, resolveEditorType, WORKSPACE_ENTRY_CONFIRM_DELETE,
  WORKSPACE_ENTRY_OPEN_EXTERNAL, WORKSPACE_ENTRY_RENAME, WORKSPACE_ENTRY_REVEAL,
} from '../workspace';

const empty: OcNodeCollection = { rootKeys: [], items: new Map(), children: new Map() };
const creations: readonly [FileAction, string][] = [
  ['new-open-card', 'newOpenCard'], ['new-state', 'newOcstate'], ['new-markdown', 'newMarkdown'],
  ['new-text', 'newText'], ['new-folder', 'newFolder'],
];
function createEntries() {
  return creations.map(([key, name]) => ({ key, title: t('sidebar.fileActions.' + name) }));
}
const actionsByKey = new Map<string, WorkspaceFileAction>([
  [WORKSPACE_ENTRY_RENAME, 'rename'], [WORKSPACE_ENTRY_OPEN_EXTERNAL, 'open-external'],
  [WORKSPACE_ENTRY_REVEAL, 'reveal'], [WORKSPACE_ENTRY_CONFIRM_DELETE, 'trash'],
  ...creations.map(([action]) => [action, action] as const),
]);
export const explorerAction = (key: string) => actionsByKey.get(key);
export function expandedDirectories(root: string, paths: readonly string[]) {
  return paths.map(path => resolveWorkspacePath(root, path)).filter(path => !!relativeWorkspacePath(root, path));
}
export function projectFiles(
  files = empty, git?: ReadonlyMap<string, string>, actions = false, hideDotFiles = false,
): OcNodeCollection {
  const items = new Map<string, OcNode>();
  for (const [key, node] of files.items) {
    if (hideDotFiles && node.label.startsWith('.')) continue;
    const entries = typeof node.contextActions === 'function' ? node.contextActions() : node.contextActions;
    const status = git?.get(key);
    const tail = node.tail ? Array.isArray(node.tail) ? node.tail : [node.tail] : [];
    items.set(key, {
      ...node, tail: status ? [...tail, status] : node.tail, renamable: actions && node.renamable !== false,
      contextActions: actions ? [
        ...(node.expandable ? createEntries() : []),
        ...(entries ?? [
          { key: WORKSPACE_ENTRY_RENAME, title: t('sidebar.fileActions.rename'), disabled: node.renamable === false },
          { key: WORKSPACE_ENTRY_REVEAL, title: t('sidebar.fileActions.reveal') },
          { key: WORKSPACE_ENTRY_OPEN_EXTERNAL, title: t('app.menu.openFile') },
        ]),
      ] : entries,
    });
  }
  const visible = (keys: readonly string[]) => keys.filter(key => items.has(key));
  return {
    items, rootKeys: visible(files.rootKeys),
    children: new Map([...files.children].map(([key, keys]) => [key, visible(keys)])),
  };
}

export function Explorer(props: FrameProps) {
  const { shell } = props;
  const { store, ports } = shell;
  const theme = useOcTheme();
  const filter = signal('');
  const selected = signal<string[]>([]);
  const managementSelected = signal<string[]>([]);
  const files = computed(() => projectFiles(ports.files?.(), ports.gitStatus?.(), !!ports.fileAction, store.state().settings.hideDotFiles));
  const management = computed<OcNodeCollection>(() => {
    const names = ['project.json', 'locale.json', 'fonts/fonts.json', 'icons', 'blocks/blocks.json', 'packages'];
    const rootKeys = names.map(name => '.opencard/' + name);
    const items = new Map<string, OcNode>();
    for (const path of rootKeys) {
      const { labelKey, icon } = resolveEditorType(path, store.project());
      items.set(path, { label: t(labelKey), visual: { type: 'icon', icon } });
    }
    return { items, rootKeys, children: new Map() };
  });
  const expanded = () => expandedDirectories(store.project(), store.workspace().expandedDirectories);
  const collapsed = () => store.workspace().sidebar?.collapsedLists ?? [];
  const toggle = (key: string) => store.updateWorkspace(ws => {
    const previous = ws.sidebar ?? { collapsedLists: [], listWeights: {} };
    const ids = previous.collapsedLists;
    return { ...ws, sidebar: { ...previous, collapsedLists: ids.includes(key) ? ids.filter(k => k !== key) : [...ids, key] } };
  });
  let beginRename: ((key: string) => void) | undefined;
  const section = (key: string, label: string) =>
    <OcButton icon={collapsed().includes(key) ? 'mdiChevronRight' : 'mdiChevronDown'} iconSide="right" label={label} size="sm"
      testID={'section-' + key} onPress={() => toggle(key)} />;
  return <>
    <View style={{ alignItems: 'flex-start' }}>{section('opened-editors', t('sidebar.openedEditors'))}</View>
    {!collapsed().includes('opened-editors') && <View style={{ maxHeight: '30%', overflow: 'hidden' }}>
      {shell.allTabs().map(tab => {
        const pane = store.workspace().panes.findIndex(p => p.tabs.some(item => item.id === tab.id));
        return <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <OcButton label={tab.title} size="sm" active={shell.current()?.id === tab.id}
            style={{ flex: 1, justifyContent: 'flex-start' }} onPress={() => store.tabs({ kind: 'activate', id: tab.id }, pane)} />
          <OcButton iconOnly icon="mdiClose" size="sm" accessibilityLabel={t('sidebar.closeEditor')}
            onPress={() => void shell.closeTab(tab.id, pane)} />
        </View>;
      })}
      {!shell.allTabs().length && <OcText tone="subtle" size="sm">{t('sidebar.noOpenedEditors')}</OcText>}
    </View>}
    <View ref={shell.anchor('workbench.management')} style={{ alignItems: 'flex-start' }}>
      {section('project-management', t('sidebar.projectManagement'))}
    </View>
    {!collapsed().includes('project-management') && !!store.project() && <OcTree testID="project-management-tree"
      data={management()} selectedKeys={managementSelected()} selectionMode="single" activationMode="single-click"
      onSelectionChange={event => managementSelected.set(event.selectedKeys)}
      onNodeActivate={({ key }) => { if (management().items.has(key)) void shell.openFile(key); }} />}
    <View ref={shell.anchor('workbench.files')} style={{ flex: 1, minHeight: 0, gap: theme.number('space-xs') }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {section('project-files', store.project().split('/').pop() || t('sidebar.files'))}
        <OcActionBar overflow="none" items={[
          { key: 'create', icon: 'mdiPlus', title: t('sidebar.fileActions.newFile'),
            disabled: !ports.fileAction, children: createEntries() },
          { key: 'open-file', icon: 'mdiFolderOpenOutline', title: t('app.menu.openFile'), disabled: !ports.openFile },
        ]} onSelect={({ key }) => {
          const action = explorerAction(key);
          if (key === 'open-file') shell.command(key);
          else if (action) void shell.fileAction(action);
        }} />
      </View>
      {!collapsed().includes('project-files') && <OcFieldInput testID="explorer-filter" fullWidth size="sm"
        placeholder={t('app.menu.filter')} value={filter()} onChange={filter.set} />}
      {!collapsed().includes('project-files') && <OcTree testID="project-tree" data={files()} fill filter={filter()}
        externalDrop={!!ports.importFiles && !!store.project()} dragHints={store.state().settings.dragHints}
        onExternalDragState={active => shell.externalDropOverTree.set(active)}
        onExternalDrop={event => void shell.run(() => ports.importFiles?.(event.payload, event.targetKey))}
        selectedKeys={selected()} expandedKeys={expanded()} selectionMode="single" activationMode="double-click"
        placeholder={t('sidebar.emptyProject')} emptyText={t('app.menu.filterEmpty')} onClearFilter={() => filter.set('')}
        registerApi={api => { beginRename = api.beginRename; }} onSelectionChange={event => selected.set(event.selectedKeys)}
        onExpansionChange={({ key, expanded: open }) => {
          const path = relativeWorkspacePath(store.project(), key);
          if (!path) return;
          const next = new Set(expanded().map(id => relativeWorkspacePath(store.project(), id)!).filter(Boolean));
          if (open) next.add(path); else next.delete(path);
          store.updateWorkspace(ws => ({ ...ws, expandedDirectories: [...next] }));
          void shell.run(() => ports.expand?.(key, open));
        }}
        onNodeActivate={({ key }) => {
          if (!files().items.get(key)?.expandable && !files().children.has(key)) void shell.openFile(key);
        }}
        onAction={({ actionKey, key }) => {
          const action = explorerAction(actionKey);
          if (action === 'rename') beginRename?.(key);
          else if (action) void shell.fileAction(action, key);
        }}
        onRenameCommit={({ key, name }) => void shell.fileAction('rename', key, name)} />}
    </View>
  </>;
}
