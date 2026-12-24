import { computed, linkedSignal, Scroll, View } from 'nsh';
import { OcButton } from '../base/OcButton';
import { OcEmpty } from '../base/OcEmpty';
import { t } from '../../foundation/i18n';
import { OcAlbum } from '../standard/OcAlbum';
import { OcBar } from '../standard/OcBar';
import type { OcNode, OcNodeAction, OcNodeCollection } from '../standard/ocNode';
import { PackageManifestContent } from './PackageManifestContent';
import { packageCovers } from './packageCovers';
import { formatPackageCoordinate, packageFileName, sortPackagesByFileName } from './PackageModel';
import type { PackageManagerIntent, PackageManifestIntent, PackagePort, ProjectPackageCatalog } from './PackageModel';
import { ProjectRegistryEditorShell } from './ProjectRegistryEditorShell';
import { ProjectResourceWorkbench } from './ProjectResourceWorkbench';
import type { ResourceWorkbenchProps } from './ProjectResourceWorkbench';

export interface PackageManagerEditorProps extends Partial<ProjectPackageCatalog> {
  port?: PackagePort;
  layout?: ResourceWorkbenchProps['layout'];
  onLayoutChange?: ResourceWorkbenchProps['onLayoutChange'];
  onIntent?: (intent: PackageManagerIntent) => void;
  onManifestIntent?: (intent: PackageManifestIntent) => void;
}

export function packageManagerPresentation() {
  return { title: t('packageManager.title'), icon: 'mdiPackageVariantClosed' };
}

function archiveActions(name: string): OcNodeAction[] {
  return [
    { key: 'package-manager.reveal', icon: 'mdiFolderOpenOutline', title: t('packageManager.reveal') },
    {
      key: 'package-manager.remove', title: t('packageManager.remove'), icon: 'mdiTrashCanOutline',
      children: [{ key: 'package-manager.confirm-remove', icon: 'mdiTrashCanOutline', iconTone: 'danger',
        title: t('packageManager.confirmRemove', { name }) }],
    },
  ];
}

export function PackageManagerEditor(props: PackageManagerEditorProps) {
  const cover = packageCovers(() => props.packages ?? [], () => props.port);
  // A card identifies a file, not a content hash. Even broken or identical copies have their own actions.
  const collection = computed<OcNodeCollection>(() => {
    const items = new Map<string, OcNode>();
    for (const entry of sortPackagesByFileName(props.packages ?? [])) {
      const label = packageFileName(entry.archivePath);
      const coordinate = formatPackageCoordinate(entry.coordinate);
      items.set(entry.archivePath, {
        label, visual: { type: 'icon', icon: 'mdiPackageVariantClosed', iconTone: 'file-opencard' },
        get cover(): OcNode['cover'] {
          const src = cover(entry);
          if (!src) return { type: 'icon', icon: 'mdiPackageVariantClosed' };
          const label = coordinate + ' ' + t('packageManifest.coverAlt');
          return typeof src === 'number' ? { type: 'frame', frame: src, label } : { type: 'image', src, label };
        },
        tail: [coordinate, ...archiveActions(label)],
      });
    }
    for (const entry of props.unreadable ?? []) {
      const label = packageFileName(entry.archivePath);
      const visual = { type: 'icon' as const, icon: 'mdiPackageVariantClosed', iconTone: 'danger' as const };
      items.set(entry.archivePath, {
        label, visual, cover: visual,
        tail: [t('packageManager.unreadable'), entry.reason, ...archiveActions(label)],
      });
    }
    return { rootKeys: [...items.keys()], items, children: new Map() };
  });
  let current = '';
  const selected = linkedSignal(() => {
    const data = collection();
    if (!data.items.has(current)) current = data.rootKeys[0] ?? '';
    return current;
  });
  const archive = computed(() => {
    const entry = props.packages?.find(pkg => pkg.archivePath === selected());
    return entry ? { ...entry, coverSrc: cover(entry) } : { archivePath: selected(), manifest: null };
  });
  const empty = computed(() => collection().rootKeys.length === 0);
  const add = () => props.onIntent?.({ kind: 'add-package' });
  const onAction = ({ key, actionKey }: { key: string; actionKey: string }) => {
    if (!collection().items.has(key)) return;
    if (actionKey === 'package-manager.reveal') props.onIntent?.({ kind: 'reveal', path: key });
    if (actionKey === 'package-manager.confirm-remove') props.onIntent?.({ kind: 'trash-file', path: key });
  };
  const stage = () => empty()
    ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <OcEmpty tone="muted" icon="mdiPackageVariantClosed" label={t('packageManager.empty')} />
        <OcButton size="sm" icon="mdiPlus" label={t('packageManager.add')} onPress={add} />
      </View>
    : <OcAlbum testID="package-album" accessibilityLabel={t('packageManager.title')} data={collection()}
        selectedKeys={[selected()]} selectionMode="single" activationMode="double-click" fill
        onSelectionChange={({ selectedKeys: [key] }) => { if (key) { current = key; selected.set(key); } }}
        onNodeActivate={({ key }) => props.onIntent?.({ kind: 'open-file', path: key })} onAction={onAction} />;
  return <ProjectRegistryEditorShell contentMode="workspace">
    <OcBar {...packageManagerPresentation()} append={empty() ? undefined :
      <OcButton size="sm" iconOnly icon="mdiPlus" accessibilityLabel={t('packageManager.add')} onPress={add} />} />
    <ProjectResourceWorkbench layoutKey="packages" layout={props.layout} onLayoutChange={props.onLayoutChange} stage={stage}
      inspector={empty() ? undefined : {
        title: t('packageManifest.information'),
        content: <Scroll testID="package-inspector" style={{ flex: 1 }}>
          <PackageManifestContent archive={archive()} compact port={props.port} onIntent={props.onManifestIntent} />
        </Scroll>,
      }} />
  </ProjectRegistryEditorShell>;
}
