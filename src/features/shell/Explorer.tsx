import { computed, signal, View } from 'nsh';
import { OcActionBar, OcButton, OcFieldInput, OcText, OcTree } from '../../components';
import type { OcNode, OcNodeCollection } from '../../components';
import { t } from '../../foundation';
import { useOcTheme } from '../../theme';
import type { FrameProps } from './WorkbenchLayout';
import { shellText } from './WorkbenchLayout';
import type { FileAction } from './ports';

const empty: OcNodeCollection = { rootKeys: [], items: new Map(), children: new Map() };
const creations: readonly [FileAction, string][] = [
  ['new-open-card', 'newOpenCard'], ['new-state', 'newOcstate'], ['new-markdown', 'newMarkdown'],
  ['new-text', 'newText'], ['new-folder', 'newFolder'],
];
function createEntries() {
  return creations.map(([key, name]) => ({ key, title: t('sidebar.fileActions.' + name) }));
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
        ...(entries ?? []),
        ...(node.expandable ? createEntries() : []),
        { key: 'rename', title: t('sidebar.fileActions.rename'), disabled: node.renamable === false },
        { key: 'reveal', title: t('sidebar.fileActions.reveal') },
        { key: 'trash', title: t('sidebar.fileActions.delete') },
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
  const files = computed(() => projectFiles(ports.files?.(), ports.gitStatus?.(), !!ports.fileAction, store.state().settings.hideDotFiles));
  const expanded = () => store.workspace().expandedDirectories;
  const collapsed = () => store.workspace().sidebar?.collapsedLists ?? [];
  const toggle = (key: string) => store.updateWorkspace(ws => {
    const previous = ws.sidebar ?? { collapsedLists: [], listWeights: {} };
    const ids = previous.collapsedLists;
    return { ...ws, sidebar: { ...previous, collapsedLists: ids.includes(key) ? ids.filter(k => k !== key) : [...ids, key] } };
  });
  let beginRename: ((key: string) => void) | undefined;
  const section = (key: string, label: string) =>
    <OcButton icon={collapsed().includes(key) ? 'mdiChevronRight' : 'mdiChevronDown'} label={label} size="sm"
      testID={'section-' + key} onPress={() => toggle(key)} />;
  return <>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <OcText bold truncate>{t('sidebar.files')}</OcText>
      <OcActionBar overflow="none" items={[
        { key: 'create', icon: 'mdiPlus', title: t('sidebar.fileActions.newFile'), disabled: !ports.fileAction, children: createEntries() },
        { key: 'open-file', icon: 'mdiFolderOpenOutline', title: t('app.menu.openFile'), disabled: !ports.openFile },
      ]} onSelect={({ key }) => key === 'open-file' ? shell.command(key) : void shell.fileAction(key as FileAction)} />
    </View>
    <OcFieldInput testID="explorer-filter" fullWidth size="sm" placeholder={t('app.menu.filter')} value={filter()} onChange={filter.set} />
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
    <View ref={shell.anchor('workbench.files')} style={{ flex: 1, minHeight: 0, gap: theme.number('space-xs') }}>
      <View style={{ alignItems: 'flex-start' }}>
        {section('project-files', store.project().split('/').pop() || t('sidebar.workspaceGroup'))}
      </View>
      {!collapsed().includes('project-files') && <OcTree testID="project-tree" data={files()} fill filter={filter()}
        selectedKeys={selected()} expandedKeys={expanded()} selectionMode="single" activationMode="double-click"
        placeholder={t('sidebar.emptyProject')} emptyText={t('app.menu.filterEmpty')} onClearFilter={() => filter.set('')}
        registerApi={api => { beginRename = api.beginRename; }} onSelectionChange={event => selected.set(event.selectedKeys)}
        onExpansionChange={({ key, expanded: open }) => {
          store.updateWorkspace(ws => ({
            ...ws, expandedDirectories: open ? [...ws.expandedDirectories, key] : ws.expandedDirectories.filter(id => id !== key),
          }));
          void shell.run(() => ports.expand?.(key, open));
        }}
        onNodeActivate={({ key }) => {
          if (!files().items.get(key)?.expandable && !files().children.has(key)) void shell.openFile(key);
        }}
        onAction={({ actionKey, key }) => {
          if (actionKey === 'rename') beginRename?.(key);
          else void shell.fileAction(actionKey as FileAction, key);
        }}
        onRenameCommit={({ key, name }) => void shell.fileAction('rename', key, name)} />}
    </View>
    <View ref={shell.anchor('workbench.management')}>
      {ports.openProfile && !!store.project() && <OcButton testID="open-profile" icon="mdiFileCodeOutline"
        label={shellText('导出配置', 'Export profile')} onPress={ports.openProfile} />}
      <View style={{ flexDirection: 'row', gap: theme.number('space-xs') }}>
        <OcButton testID="project-management" icon="mdiCogOutline" variant="soft" label={t('sidebar.projectManagement')}
          style={{ flex: 1 }} disabled={!ports.openFile || !store.project()}
          onPress={() => void shell.openFile('.opencard/project.json')} />
        <OcButton testID="open-packages" icon="mdiPackageVariantClosed" iconOnly accessibilityLabel={t('packageManager.title')}
          disabled={!ports.openFile || !store.project()} onPress={() => void shell.openFile('.opencard/packages')} />
      </View>
    </View>
  </>;
}
