import { computed, signal, View } from 'nsh';
import { Scroll } from 'nsh';
import { OcButton } from '../base/OcButton';
import { OcEmpty } from '../base/OcEmpty';
import { OcText } from '../base/OcText';
import { getLocale, t } from '../../foundation/i18n';
import { OcAlbum } from '../standard/OcAlbum';
import { OcProgressBar } from '../standard/OcProgressBar';
import type { OcNode, OcNodeCollection } from '../standard/ocNode';
import { PackageManifestContent } from './PackageManifestContent';
import { formatPackageCoordinate, packageFileName, sortPackagesByFileName } from './PackageModel';
import type {
  PackageBuildProgress, PackageListEntry, PackageManagerIntent,
  PackageManifestIntent, PackagePort, UnreadablePackage,
} from './PackageModel';

export interface PackageManagerEditorProps {
  /** Read-only projections of readable archives in the scanned directory. */
  packages?: readonly PackageListEntry[];
  unreadable?: readonly UnreadablePackage[];
  /** Non-null while an install/build task runs on the reliable lane. */
  progress?: PackageBuildProgress | null;
  busy?: boolean;
  port?: PackagePort;
  onInstalled?: (path: string) => void;
  onIntent?: (intent: PackageManagerIntent) => void;
  onManifestIntent?: (intent: PackageManifestIntent) => void;
}

export function packageManagerPresentation() {
  return { title: t('packageManager.title'), icon: 'mdiPackageVariantClosed' };
}

const entryKey = (path: string) => `pkg:${path}`;
const unreadableKey = (path: string) => `pkg-bad:${path}`;

export function PackageManagerEditor(props: PackageManagerEditorProps) {
  const selection = signal<string[]>([]);
  const packages = () => sortPackagesByFileName(props.packages ?? []);
  const bad = () => sortPackagesByFileName(props.unreadable ?? []);
  const install = () => getLocale() === 'zh-CN' ? '安装包' : 'Install';
  const removing = signal('');
  const installing = signal(false);
  const installError = signal('');
  const installProgress = signal<PackageBuildProgress | null>(null);
  const busy = () => installing() || !!props.busy;
  const progress = () => props.progress ?? installProgress();

  const collection = (): OcNodeCollection => {
    const items = new Map<string, OcNode>();
    const rootKeys: string[] = [];
    const reveal = (path: string) => ({
      key: 'package-manager.reveal', icon: 'mdiFolderOpenOutline',
      title: t('packageManager.reveal'), alwaysVisible: true,
    });
    for (const entry of packages()) {
      const key = entryKey(entry.archivePath);
      rootKeys.push(key);
      const coordinate = formatPackageCoordinate(entry.coordinate);
      items.set(key, {
        label: packageFileName(entry.archivePath),
        visual: { type: 'icon', icon: 'mdiPackageVariantClosed' },
        cover: entry.coverSrc
          ? { type: 'image', src: entry.coverSrc, label: entry.manifest.title }
          : undefined,
        tail: [
          coordinate,
          reveal(entry.archivePath),
          {
            key: 'package-manager.install', icon: 'mdiPackageVariantClosed',
            title: install(), alwaysVisible: true,
            disabled: busy() || !entry.fingerprint,
          },
          {
            key: 'package-manager.remove', icon: 'mdiTrashCanOutline',
            title: t('packageManager.remove'), alwaysVisible: true,
            children: [{
              key: 'package-manager.confirm-remove',
              icon: 'mdiTrashCanOutline',
              title: t('packageManager.confirmRemove', { name: packageFileName(entry.archivePath) }),
            }],
          },
        ],
      });
    }
    for (const entry of bad()) {
      const key = unreadableKey(entry.archivePath);
      rootKeys.push(key);
      items.set(key, {
        label: packageFileName(entry.archivePath),
        tone: 'danger',
        visual: { type: 'icon', icon: 'mdiPackageVariantClosed', iconTone: 'danger' },
        tail: `${t('packageManager.unreadable')}: ${entry.reason}`,
      });
    }
    return { rootKeys, items, children: new Map() };
  };

  const selected = computed(() => {
    const keys = collection().rootKeys;
    const current = selection();
    if (keys.length === 0) return [];
    return current[0] && keys.includes(current[0]) ? current : [keys[0]];
  });
  const selectedIssue = () => bad().find(item => unreadableKey(item.archivePath) === selected()[0]);

  const emit = (intent: PackageManagerIntent) => props.onIntent?.(intent);
  const pathOf = (key: string) => key.replace(/^(pkg|pkg-bad):/, '');
  const selectedEntry = () => {
    const key = selected()[0];
    if (!key) return null;
    return packages().find(p => entryKey(p.archivePath) === key) ?? null;
  };

  const onAction = async (e: { key: string; actionKey: string }) => {
    const path = pathOf(e.key);
    if (busy()) return;
    if (e.actionKey === 'package-manager.reveal') emit({ kind: 'reveal', path });
    else if (e.actionKey === 'package-manager.confirm-remove') emit({ kind: 'trash-file', path });
    else if (e.actionKey === 'package-manager.install') {
      const entry = packages().find(p => p.archivePath === path);
      if (!entry?.fingerprint) return;
      if (!props.port?.installPackage) {
        emit({ kind: 'install-package', path, fingerprint: entry.fingerprint });
        return;
      }
      installing.set(true);
      installError.set('');
      try {
        await props.port.installPackage(path, entry.fingerprint, installProgress.set);
        props.onInstalled?.(path);
      } catch (cause) {
        installError.set(cause instanceof Error ? cause.message : String(cause));
      } finally {
        installing.set(false);
        installProgress.set(null);
      }
    }
  };

  const empty = () => packages().length === 0 && bad().length === 0;
  const remove = (path: string) => {
    if (removing() === path) {
      removing.set('');
      emit({ kind: 'trash-file', path });
    } else removing.set(path);
  };
  return <View style={{ flex: 1, gap: 12, padding: 16 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <OcText size="lg" bold>{t('packageManager.title')}</OcText>
      </View>
      {!empty() ? <OcButton variant="soft" size="sm" icon="mdiPlus"
        label={t('packageManager.add')} onPress={() => emit({ kind: 'add-package' })} /> : null}
    </View>
    {installError() ? <OcText role="alert" tone="danger">{installError()}</OcText> : null}
    {progress() ? <OcProgressBar value={progress()!.done} max={progress()!.total}
      text={`${progress()!.done}/${progress()!.total}`} /> : null}
    {empty() ? <View style={{ flex: 1, justifyContent: 'center' }}>
      <OcEmpty icon={'mdiPackageVariantClosed'} label={t('packageManager.empty')}>
        <OcButton variant="soft" icon={'mdiPlus'} label={t('packageManager.add')}
          onPress={() => emit({ kind: 'add-package' })} />
      </OcEmpty>
    </View> : <View style={{ flex: 1, flexDirection: 'row', gap: 12, minHeight: 0 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <OcAlbum data={collection()} selectedKeys={selected()} selectionMode="single"
          activationMode="double-click" actionVisibility="always" fill
          onSelectionChange={e => { removing.set(''); selection.set(e.selectedKeys); }}
          onNodeActivate={e => emit({ kind: 'open-file', path: pathOf(e.key) })}
          onAction={onAction} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Scroll style={{ flex: 1 }}>
          <View style={{ padding: 4 }}>
            {selectedEntry() ? <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <OcButton label={install()} disabled={busy() || !selectedEntry()?.fingerprint} testID="package-install"
                  onPress={() => onAction({ key: selected()[0]!, actionKey: 'package-manager.install' })} />
                <OcButton testID="package-remove" disabled={busy()} onPress={() => remove(selectedEntry()!.archivePath)}
                  label={removing() ? t('packageManager.confirmRemove', { name: packageFileName(removing()) })
                    : t('packageManager.remove')} />
              </View>
              <PackageManifestContent archive={selectedEntry()!} compact port={props.port} onIntent={props.onManifestIntent} />
            </View>
              : <View style={{ gap: 8 }}>
                <OcEmpty icon="mdiPackageVariantClosed" label={t('packageManifest.unavailable')} />
                <OcText tone="danger">{selectedIssue()?.reason}</OcText>
                <OcButton label={t('packageManager.reveal')} onPress={() => {
                  const issue = selectedIssue();
                  if (issue) emit({ kind: 'reveal', path: issue.archivePath });
                }} />
              </View>}
          </View>
        </Scroll>
      </View>
    </View>}
  </View>;
}
