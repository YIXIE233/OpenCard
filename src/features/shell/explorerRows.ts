import type { OcNode, OcNodeCollection } from '../../components';
import { formatPackageCoordinate } from '../../components/editors/PackageModel';
import type { ProjectPackageCatalog } from '../../components/editors/PackageModel';
import { t } from '../../foundation';
import { getPathBasename, getPathDirectory, resolveWorkspacePath, splitEntryName } from '../workspace/workspacePaths';
import { resolveEditorType } from '../workspace/editorResolver';
import { workspaceEntryActions, WORKSPACE_ENTRY_COPY_ABSOLUTE, WORKSPACE_ENTRY_COPY_RELATIVE } from '../workspace/workspaceTree';

const empty: OcNodeCollection = { rootKeys: [], items: new Map(), children: new Map() };
function entryPresenter(actions: boolean, selected: () => readonly string[]) {
  const labels = {
    rename: t('sidebar.fileActions.rename'), reveal: t('sidebar.fileActions.reveal'), delete: t('sidebar.fileActions.delete'),
    confirmDeleteFile: (fileName: string) => t('sidebar.fileActions.confirmDeleteFile', { fileName }),
    confirmDeleteSelected: (count: number) => t('sidebar.fileActions.confirmDeleteSelected', { count }),
  };
  const copies = [
    { key: WORKSPACE_ENTRY_COPY_RELATIVE, title: t('sidebar.fileActions.copyRelativePath'), icon: 'mdiContentCopy' },
    { key: WORKSPACE_ENTRY_COPY_ABSOLUTE, title: t('sidebar.fileActions.copyAbsolutePath'), icon: 'mdiContentCopy' },
  ];
  return (key: string, node: OcNode, decoration?: { status?: string; coordinate?: string }): OcNode => {
    const writable = actions && node.renamable !== false;
    // Selection changes must update both menus without rebuilding every row.
    const commands = () => {
      const keys = selected();
      return workspaceEntryActions(node.label, keys.includes(key) ? keys.length : 1, labels);
    };
    return {
      ...node, renamable: writable,
      get tail() {
        const tail = node.tail ? Array.isArray(node.tail) ? [...node.tail] : [node.tail] : [];
        if (writable && !node.tail) {
          const { rename, trash } = commands();
          tail.push(rename, trash);
        }
        if (decoration?.coordinate) tail.unshift(decoration.coordinate);
        if (decoration?.status) tail.push(decoration.status);
        return tail.length ? tail : undefined;
      },
      contextActions: actions ? () => {
        const { rename, reveal, divider, trash } = commands();
        return writable ? [rename, reveal, ...copies, divider, trash] : [reveal, ...copies];
      } : node.contextActions,
    };
  };
}
export function projectFiles(
  files = empty, git?: ReadonlyMap<string, string>, actions = false, hideDotFiles = false,
  selected: () => readonly string[] = () => [],
): OcNodeCollection {
  const items = new Map<string, OcNode>();
  const row = entryPresenter(actions, selected);
  for (const [key, node] of files.items) {
    if (!hideDotFiles || !node.label.startsWith('.')) items.set(key, row(key, node, { status: git?.get(key) }));
  }
  const visible = (keys: readonly string[]) => keys.filter(key => items.has(key));
  return {
    items, rootKeys: visible(files.rootKeys),
    children: new Map([...files.children].map(([key, keys]) => [key, visible(keys)])),
  };
}

export const addPackage = 'project-package-add';
export function projectManagement(root: string, catalog: ProjectPackageCatalog | undefined, actions: boolean, canAdd: boolean) {
  const names = ['project.json', 'locale.json', 'fonts/fonts.json', 'icons', 'blocks/blocks.json', 'packages'];
  const rootKeys = names.map(name => resolveWorkspacePath(root, '.opencard/' + name));
  const items = new Map<string, OcNode>();
  const children = new Map<string, string[]>();
  const directory = resolveWorkspacePath(root, '.opencard/packages');
  for (const key of rootKeys) {
    const { labelKey, icon, iconTone } = resolveEditorType(key, root);
    const tail = key === directory ? { key: addPackage, title: t('packageManager.add'), icon: 'mdiPlus', disabled: !canAdd } : undefined;
    items.set(key, { label: t(labelKey), visual: { type: 'icon', icon, iconTone }, tail });
  }
  if (catalog) {
    const row = entryPresenter(actions, () => []);
    const byPath = new Map(catalog.packages.map(pkg => [pkg.archivePath, pkg]));
    const keys = [...byPath.keys(), ...catalog.unreadable.map(pkg => pkg.archivePath)]
      .filter(key => getPathDirectory(key) === directory && /\.ocpack$/i.test(key)).sort((a, b) => a.localeCompare(b));
    // Keep every filename, but show the declared coordinate only on the first copy of the same content.
    const seen = new Set<string>();
    for (const key of keys) {
      const { icon, iconTone } = resolveEditorType(key, root);
      const label = getPathBasename(key);
      const pkg = byPath.get(key);
      const coordinate = pkg && !seen.has(pkg.fingerprint) ? formatPackageCoordinate(pkg.coordinate) : undefined;
      if (pkg) seen.add(pkg.fingerprint);
      items.set(key, row(key, {
        label, visual: { type: 'icon', icon, iconTone }, draggable: false,
        renameSelection: { start: 0, end: splitEntryName(label).stem.length },
      }, { coordinate }));
    }
    if (keys.length) children.set(directory, keys);
  }
  return { items, rootKeys, children };
}
