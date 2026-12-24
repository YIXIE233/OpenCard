import { computed, linkedSignal, signal, View } from 'nsh';
import type { JSX, ViewRef } from 'nsh';
import { OcActionBar, OcActionInput, OcButton, OcResizeHandle, OcText, OcTree } from '../../components';
import type { OcNode, OcNodeCollection, OcNodeDropRule } from '../../components';
import { t } from '../../foundation';
import { useOcTheme } from '../../theme';
import { EditorTabs } from './EditorPane';
import type { FrameProps } from './WorkbenchLayout';
import type { FileAction, WorkspaceFileAction } from './ports';
import {
  getPathBasename, getPathDirectory, isManagedWorkspacePath, isSameOrDescendantIdentity, pathIdentity,
  relativeWorkspacePath, resolveWorkspacePath, resolveEditorType, WORKSPACE_ENTRY_CONFIRM_DELETE,
  WORKSPACE_ENTRY_OPEN_EXTERNAL, WORKSPACE_ENTRY_RENAME, WORKSPACE_ENTRY_REVEAL,
} from '../workspace';

const empty: OcNodeCollection = { rootKeys: [], items: new Map(), children: new Map() };
const creations: readonly [FileAction, string, string][] = [
  ['new-open-card', 'newOpenCard', 'mdiCardsOutline'], ['new-state', 'newOcstate', 'mdiViewDashboard'],
  ['new-markdown', 'newMarkdown', 'mdiLanguageMarkdownOutline'], ['new-text', 'newText', 'mdiCardTextOutline'],
  ['new-folder', 'newFolder', 'mdiFolderPlusOutline'],
];
function createEntries() {
  return creations.map(([key, name, icon]) => ({ key, title: t('sidebar.fileActions.' + name), icon }));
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

const lists = ['opened-editors', 'project-management', 'project-files'] as const;
type List = typeof lists[number];
const anchors = { 'opened-editors': '', 'project-management': 'workbench.management', 'project-files': 'workbench.files' };

function ListFilter(props: { id: string; value: string | null; change: (query: string | null) => void; expand: () => void }) {
  const title = () => t('app.menu.filter');
  const open = computed(() => props.value !== null);
  return <>{!open()
    ? <OcButton testID={props.id + '-open'} iconOnly size="sm" icon="mdiMagnify" accessibilityLabel={title()}
        onPress={() => { props.expand(); props.change(''); }} />
    : <OcActionInput testID={props.id} size="sm" item={{ type: 'input', key: 'filter', value: props.value ?? '',
        title: title(), placeholder: title(), live: true, autofocus: true, width: 16 }}
        onChange={props.change} onBlur={() => { if (!props.value) props.change(null); }} />}</>;
}

export function Explorer(props: FrameProps) {
  const { shell } = props;
  const { store, ports } = shell;
  const theme = useOcTheme();
  const filter = shell.sidebarFilters.projectFiles;
  const openedFilter = shell.sidebarFilters.openedEditors;
  const project = computed(() => store.project());
  const activePath = computed(() => {
    const path = shell.current()?.path;
    return path ? resolveWorkspacePath(store.project(), path) : '';
  });
  const selected = linkedSignal(() => activePath() ? [activePath()] : []);
  const managementSelected = () => {
    const path = relativeWorkspacePath(store.project(), activePath());
    return path && management().items.has(path) ? [path] : [];
  };
  const hideDotFiles = computed(() => store.state().settings.hideDotFiles);
  const files = computed(() => projectFiles(ports.files?.(), ports.gitStatus?.(), !!ports.fileAction, hideDotFiles()));
  const management = computed<OcNodeCollection>(() => {
    const names = ['project.json', 'locale.json', 'fonts/fonts.json', 'icons', 'blocks/blocks.json', 'packages'];
    const rootKeys = names.map(name => '.opencard/' + name);
    const items = new Map<string, OcNode>();
    for (const path of rootKeys) {
      const { labelKey, icon, iconTone } = resolveEditorType(path, store.project());
      items.set(path, { label: t(labelKey), visual: { type: 'icon', icon, iconTone } });
    }
    return { items, rootKeys, children: new Map() };
  });
  // A tab change clones workspace data. Keep the focused tree row alive for activation.
  const expanded = computed(() => expandedDirectories(store.project(), store.workspace().expandedDirectories), {
    equals: (a, b) => a.length === b.length && a.every((key, index) => key === b[index]),
  });
  const activeLists = () => store.project() ? lists : lists.slice(0, 1);
  // A preview updates the workspace, not list visibility. Recreating the list
  // body on every workspace write drops the native focus before Enter arrives.
  const hidden = new Map(lists.map(key => [key, computed(() =>
    !shell.highlights(anchors[key]) && !!store.workspace().sidebar?.collapsedLists.includes(key))]));
  const collapsed = (key: List) => hidden.get(key)!();
  let bodyRef: ViewRef | null = null;
  const toggle = (key: List, only = false) => {
    const duration = theme.duration(theme.number('duration'));
    if (duration) bodyRef?.animateLayout({ duration, type: 'bezier', bezier: [0.2, 0, 0, 1] });
    store.updateWorkspace(ws => {
      const previous = ws.sidebar ?? { collapsedLists: [], listWeights: {} };
      const ids = new Set(previous.collapsedLists);
      if (only) {
        for (const item of activeLists()) if (item !== key) ids.add(item);
        ids.delete(key);
      } else if (!ids.delete(key)) ids.add(key);
      return { ...ws, sidebar: { ...previous, collapsedLists: [...ids] } };
    });
  };
  const heights = new Map<List, number>();
  const preview = signal<Record<string, number> | undefined>(undefined);
  const scale = signal(0);
  const weight = (key: List) => preview()?.[key] ?? store.workspace().sidebar?.listWeights[key] ?? 1;
  const openLists = computed(() => activeLists().filter(key => !collapsed(key)));
  const total = computed(() => openLists().reduce((sum, key) => sum + weight(key), 0));
  const minHeight = () => theme.number('sidebar-tree-min-height');
  const resize = (key: List, next: List) => {
    const pair = () => weight(key) + weight(next);
    const weights = (value: number) => ({ [key]: value, [next]: pair() - value });
    return <OcResizeHandle testID={'resize-' + key} label={t('app.shell.resizeSidebarLists')} appearance="invisible"
      style={{ position: 'absolute', bottom: 0, left: 0, right: 0 }} value={weight(key)}
      maximum={pair()} minimum={0} unitsPerPixel={scale()} step={pair() / 20}
      onResizeStart={() => {
        const room = (heights.get(key) ?? 0) + (heights.get(next) ?? 0) - minHeight() * 2;
        scale.set(room > 0 ? pair() / room : 0);
      }}
      onUpdateValue={value => preview.set(weights(value))} onResizeCancel={() => preview.set(undefined)}
      onResizeEnd={({ value }) => {
        // Workspace persistence only accepts positive weights, including at the minimum-height stop.
        const change = { [key]: Math.max(value, Number.EPSILON), [next]: Math.max(pair() - value, Number.EPSILON) };
        store.updateWorkspace(ws => ({ ...ws, sidebar: {
          collapsedLists: ws.sidebar?.collapsedLists ?? [], listWeights: { ...ws.sidebar?.listWeights, ...change },
        } }));
        preview.set(undefined);
      }} />;
  };
  const after = (key: List) => {
    const index = openLists().indexOf(key);
    return index < 0 ? undefined : openLists()[index + 1];
  };
  const directory = (key: string) => {
    const entry = files().items.get(key);
    return entry?.expandable || entry?.childCount !== undefined || files().children.has(key);
  };
  const projectMovePlan = (move: Parameters<OcNodeDropRule>[0]):
    | { denied: string }
    | { label: string; landing: { targetKey: string | null; position: 'inside' }; moves: string[] } => {
    const root = store.project();
    if (!root) return { denied: t('sidebar.dropDenied.managed') };
    const target = move.targetKey ? resolveWorkspacePath(root, move.targetKey) : '';
    const destination = !target
      ? (move.position === 'inside' ? root : '')
      : target === root || !relativeWorkspacePath(root, target) || isManagedWorkspacePath(root, target)
        ? ''
        : move.position === 'inside' && directory(target) ? target : getPathDirectory(target) || root;
    if (!destination) return { denied: t('sidebar.dropDenied.managed') };
    const sources = [...new Set(move.keys)].filter(key => !isManagedWorkspacePath(root, key));
    if (move.keys.length > 0 && sources.length === 0) return { denied: t('sidebar.dropDenied.managed') };
    if (sources.some(key => isSameOrDescendantIdentity(destination, key))) return { denied: t('sidebar.dropDenied.self') };
    const moves = sources
      .filter(key => !sources.some(other => other !== key && isSameOrDescendantIdentity(key, other)))
      .filter(key => pathIdentity(getPathDirectory(key)) !== pathIdentity(destination));
    if (move.keys.length > 0 && !moves.length) return { denied: t('sidebar.dropDenied.same') };
    return {
      label: t('sidebar.dropInto', { name: getPathBasename(destination) }),
      landing: { targetKey: destination === root ? null : destination, position: 'inside' },
      moves,
    };
  };
  const projectDropRule: OcNodeDropRule = move => {
    const plan = projectMovePlan(move);
    return 'moves' in plan ? { label: plan.label, landing: plan.landing } : plan;
  };
  const creationFolder = () => {
    const entry = selected()[0];
    if (!entry || !files().items.has(entry)) return '';
    const parent = directory(entry) ? entry : getPathDirectory(entry);
    return relativeWorkspacePath(store.project(), parent) ? parent : '';
  };
  const section = (key: List, label: string, body: () => JSX.Element) => {
    const query = key === 'opened-editors' ? openedFilter : filter;
    const hint = anchors[key];
    return <View testID={'list-' + key} ref={hint ? shell.anchor(hint) : undefined}
      onLayout={event => { heights.set(key, event.bounds.size.height); }}
      style={{ position: 'relative', overflow: 'hidden', gap: theme.number('space-2xs'),
        flexBasis: collapsed(key) ? theme.number('size-md') : minHeight(), minHeight: collapsed(key) ? 0 : minHeight(),
        flexShrink: collapsed(key) ? 0 : 1, flexGrow: collapsed(key) ? 0 : weight(key) / total() }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.number('space-md') }}>
        <OcButton icon={collapsed(key) ? 'mdiChevronRight' : 'mdiChevronDown'} iconSide="right" size="sm"
          style={{ borderWidth: 0, paddingHorizontal: theme.number('space-xs'), flexShrink: 1, justifyContent: 'flex-start' }}
          testID={'section-' + key} accessibilityLabel={label} accessibilityState={{ expanded: !collapsed(key) }}
          onPress={event => toggle(key, event.clickCount === 2)}>
          <OcText truncate style={{ fontWeight: '500', flexShrink: 1 }}>{label}</OcText>
        </OcButton>
        {key !== 'project-management' && <View style={{ flexDirection: 'row', alignItems: 'center',
          flexShrink: 1, minWidth: 0, gap: theme.number('space-2xs') }}>
          <ListFilter id={key === 'project-files' ? 'explorer-filter' : 'opened-filter'} value={query()} change={query.set}
            expand={() => { if (collapsed(key)) toggle(key); }} />
          {key === 'project-files' && <OcActionBar items={[
            { key: 'reveal', icon: 'mdiFolderOpenOutline', title: t('sidebar.fileActions.reveal'), disabled: !shell.bridge.reveal },
            { key: 'create', icon: 'mdiFilePlusOutline', title: t('sidebar.fileActions.newFile'), disabled: !ports.fileAction,
              children: createEntries().filter(entry => entry.key !== 'new-folder') },
            { key: 'new-folder', icon: 'mdiFolderPlusOutline', title: t('sidebar.fileActions.newFolder'), disabled: !ports.fileAction },
          ]} onSelect={({ key }) => {
            const action = explorerAction(key);
            if (key === 'reveal') void shell.run(() => shell.bridge.reveal?.(store.project()));
            else if (action) void fileAction(action, creationFolder());
          }} />}
        </View>}
      </View>
      {!collapsed(key) && <View style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>{body()}</View>}
      {after(key) && resize(key, after(key)!)}
    </View>;
  };
  const expandDirectory = (key: string, open: boolean) => {
    const path = relativeWorkspacePath(store.project(), key);
    if (!path) return;
    const next = new Set(store.workspace().expandedDirectories);
    if (open) next.add(path); else next.delete(path);
    store.updateWorkspace(ws => ({ ...ws, expandedDirectories: [...next] }));
    void shell.run(() => ports.expand?.(key, open));
  };
  let beginRename: ((key: string) => void) | undefined;
  const fileAction = async (action: WorkspaceFileAction, key: string, name?: string) => {
    const root = project();
    const creation = creations.find(([kind]) => kind === action);
    if (creation && key && !expanded().includes(key)) expandDirectory(key, true);
    const base = creation ? t('sidebar.fileActions.' + creation[1] + 'Name') : name;
    const path = await shell.fileAction(action, key, base);
    if (!path || project() !== root) return;
    if (creation) {
      if (collapsed('project-files')) toggle('project-files');
      // Programmatic selection must not dispatch a click and open a preview.
      selected.set([path]);
      queueMicrotask(() => { if (project() === root && selected()[0] === path) beginRename?.(path); });
    } else if (action === 'rename') {
      selected.set(selected().map(item => item === key ? path : item));
    }
  };
  return <View style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
    <OcButton block testID={store.project() ? 'new-open-card' : 'open-project'}
      icon={store.project() ? 'mdiFilePlusOutline' : 'mdiFolderOpenOutline'}
      label={t(store.project() ? 'app.menu.newOpenCard' : 'sidebar.openProject')}
      disabled={store.project() ? !ports.newDocument : !shell.bridge.chooseFolder}
      style={{ borderWidth: 0, paddingHorizontal: theme.number('space-sm'), gap: theme.number('space-xs'), justifyContent: 'flex-start' }}
      onPress={() => shell.command(store.project() ? 'new-open-card' : 'open-project')} />
    <View ref={ref => { bodyRef = ref; }} style={{ flex: 1, minHeight: 0,
      overflow: 'hidden', gap: theme.number('space-2xs'), paddingVertical: theme.number('space-xs') }}>
      {section('opened-editors', t('sidebar.openedEditors'), () => <EditorTabs shell={shell} filter={openedFilter() ?? ''} />)}
      {!!project() && section('project-management', t('sidebar.projectManagement'), () =>
        <OcTree testID="project-management-tree" fill data={management()} selectedKeys={managementSelected()}
          selectionMode="single" activationMode="none"
          onSelectionChange={({ selectedKeys: [key] }) => {
            if (key && management().items.has(key)) void shell.openPreviewFile(key);
          }} />)}
      {!!project() && section('project-files', project().split('/').pop() || t('sidebar.files'), () =>
      <OcTree testID="project-tree" data={files()} fill virtualized filter={filter() ?? ''}
        externalDrop={!!ports.importFiles && !!store.project()} dragHints={store.state().settings.dragHints}
        onExternalDragState={active => shell.externalDropOverTree.set(active)}
        dropRule={projectDropRule}
        onExternalDrop={event => void shell.run(() => ports.importFiles?.(event.payload, event.targetKey))}
        selectedKeys={selected()} expandedKeys={expanded()} selectionMode="multiple" activationMode="double-click"
        placeholder={t(filter()?.trim() ? 'app.menu.filterEmpty' : 'sidebar.emptyProject')} onClearFilter={() => filter.set(null)}
        registerApi={api => { beginRename = api.beginRename; }}
        onSelectionChange={({ selectedKeys }) => {
          selected.set(selectedKeys);
          const [key] = selectedKeys;
          if (selectedKeys.length === 1 && key && !directory(key)) void shell.openPreviewFile(key);
        }}
        onExpansionChange={({ key, expanded: open }) => expandDirectory(key, open)}
        onNodeActivate={({ key }) => {
          if (directory(key)) expandDirectory(key, !expanded().includes(key));
          else if (resolveEditorType(key, store.project()).fileTypeId !== 'font') void shell.openFile(key);
        }}
        onAction={({ actionKey, key }) => {
          const action = explorerAction(actionKey);
          if (action === 'rename') beginRename?.(key);
          else if (action) void fileAction(action, key);
        }}
        onRenameCommit={({ key, name }) => void fileAction('rename', key, name)}
        onMove={event => {
          const plan = projectMovePlan(event);
          if (!('moves' in plan) || !ports.moveEntry) return;
          void shell.run(async () => {
            for (const source of plan.moves) {
              const target = resolveWorkspacePath(plan.landing.targetKey ?? store.project(), getPathBasename(source));
              await ports.moveEntry!(source, target);
            }
          });
        }} />)}
    </View>
  </View>;
}
