import { linkedSignal, signal, View } from 'nsh';
import { OcButton } from '../base/OcButton';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcPanel } from '../base/OcPanel';
import { OcText } from '../base/OcText';
import { t } from '../../foundation/i18n';
import { OcDialog } from '../standard/OcDialog';
import { OcProgressBar } from '../standard/OcProgressBar';
import { OcTree } from '../standard/OcTree';
import type { OcNode, OcNodeCollection } from '../standard/ocNode';
import {
  buildSelection, builderCacheOf, candidateGroup, formatPackageCoordinate,
  parsePackageCoordinate, resolveCandidateSelection,
} from './PackageModel';
import type {
  PackageBuilderCache, PackageBuilderInitial, PackageBuildCandidate,
  PackageBuildProgress, PackageBuildRequest, PackagePort,
} from './PackageModel';

export interface PackageBuilderDialogProps {
  open: boolean;
  candidates?: readonly PackageBuildCandidate[];
  initial?: PackageBuilderInitial;
  /** Project cover label resolved by the host (auto-included when set). */
  coverLabel?: string;
  busy?: boolean;
  /** Another build task is already running on the shell progress lane. */
  buildTaskBusy?: boolean;
  progress?: PackageBuildProgress | null;
  error?: string | null;
  port?: PackagePort;
  onClose?: () => void;
  onBuildRequest?: (request: PackageBuildRequest) => void;
  onBuilt?: (result: { outputPath: string; fingerprint: string }) => void;
  onProgress?: (progress: PackageBuildProgress) => void;
  /** Persist identity + selection for the next open of this project. */
  onRemember?: (cache: PackageBuilderCache) => void;
}

const GROUP_KEYS = ['fonts', 'icons', 'customBlocks', 'other'] as const;
type GroupKey = (typeof GROUP_KEYS)[number];
const groupTitleKey: Record<GroupKey, string> = {
  fonts: 'resourcePackage.fonts', icons: 'resourcePackage.icons',
  customBlocks: 'resourcePackage.customBlocks', other: 'resourcePackage.otherFiles',
};
const groupIcon: Record<GroupKey, string> = {
  fonts: 'mdiFormatText', icons: 'mdiStickerEmoji',
  customBlocks: 'mdiToyBrickOutline',
  other: 'mdiFileOutline',
};

export function PackageBuilderDialog(props: PackageBuilderDialogProps) {
  const name = linkedSignal(() => props.initial?.name ?? '');
  const title = linkedSignal(() => props.initial?.title ?? '');
  const author = linkedSignal(() => props.initial?.author ?? '');
  const version = linkedSignal(() => props.initial?.version ?? '');
  const selected = linkedSignal<string[]>(() =>
    [...resolveCandidateSelection(props.candidates ?? [], props.initial?.selectedIds)]);
  const cursor = signal<string[]>([]);
  const expanded = signal<string[]>([...GROUP_KEYS]);
  const localBusy = signal(false);
  const localError = signal('');
  const localProgress = signal<PackageBuildProgress | null>(null);

  const candidates = () => props.candidates ?? [];
  const busy = () => (props.busy ?? false) || localBusy();
  const progress = () => props.progress ?? localProgress();
  const coordinate = () => parsePackageCoordinate(
    `${author().trim()}/${name().trim()}@${version().trim()}`,
  );
  const canBuild = () => coordinate() !== null && selected().length > 0
    && !busy() && props.buildTaskBusy !== true;
  const selectedSet = () => new Set(selected());

  const toggle = (id: string) => {
    if (busy()) return;
    const next = new Set(selected());
    if (next.has(id)) next.delete(id); else next.add(id);
    selected.set([...next]);
  };

  const collection = (): OcNodeCollection => {
    const items = new Map<string, OcNode>();
    const children = new Map<string, readonly string[]>();
    const chosen = selectedSet();
    for (const group of GROUP_KEYS) {
      items.set(group, {
        label: t(groupTitleKey[group]),
        visual: { type: 'icon', icon: groupIcon[group] },
        expandable: true,
      });
      const kids = candidates().filter(c => candidateGroup(c.kind) === group);
      children.set(group, kids.map(c => c.id));
      for (const c of kids) {
        const isSel = chosen.has(c.id);
        items.set(c.id, {
          label: c.label,
          searchText: [c.label, c.subtitle].join(' '),
          tone: isSel ? 'accent' : 'default',
          tail: [{
            key: 'builder.toggle',
            icon: isSel ? 'mdiCheck' : 'mdiPlus',
            title: t(isSel ? 'resourcePackage.deselect' : 'resourcePackage.select'),
            alwaysVisible: true, active: isSel,
          }],
        });
      }
    }
    return { rootKeys: [...GROUP_KEYS], items, children };
  };

  const counts = () => GROUP_KEYS.map(group => ({
    group, count: candidates().filter(c => candidateGroup(c.kind) === group && selectedSet().has(c.id)).length,
  }));

  const request = (outputPath: string): PackageBuildRequest | null => {
    const coord = coordinate();
    if (!coord) return null;
    return {
      outputPath, author: coord.author, name: coord.name, version: coord.version,
      title: title().trim() || coord.name,
      ...buildSelection(candidates(), selectedSet()),
    };
  };

  const submit = async () => {
    if (!canBuild()) return;
    props.onRemember?.(builderCacheOf(
      { name: name(), title: title(), author: author(), version: version() }, selectedSet(),
    ));
    localBusy.set(true);
    localError.set('');
    localProgress.set(null);
    try {
      const outputPath = props.port?.pickSavePath ? await props.port.pickSavePath() : '';
      if (outputPath === null) return;
      const req = request(outputPath);
      if (!req) return;
      props.onBuildRequest?.(req);
      if (!props.port?.buildPackage) return;
      const result = await props.port.buildPackage(req, p => {
        localProgress.set(p); props.onProgress?.(p);
      });
      props.onBuilt?.(result);
    } catch (error) {
      localError.set(error instanceof Error ? error.message : String(error));
    } finally {
      localBusy.set(false);
    }
  };

  const field = (
    label: string, value: () => string, onChange: (v: string) => void, mono = false, readonly = false,
  ) => (
    <View style={{ gap: 4 }}>
      <OcText size="sm" tone="muted">{label}</OcText>
      <OcFieldInput value={value()} accessibilityLabel={label} fullWidth mono={mono} readonly={readonly} disabled={busy()}
        onChange={onChange} />
    </View>
  );

  return <OcDialog testID="package-builder" open={props.open} title={t('resourcePackage.builderTitle')}
    description={t('resourcePackage.contentsDescription')} size="xl"
    heightMode="fixed" height="workspace" as="form" scrollable={false}
    dismissible={!busy()} closeOnBackdrop={!busy()}
    onRequestClose={() => { if (!busy()) props.onClose?.(); }}
    onSubmit={() => { void submit(); }}
    footer={<View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>
      <OcButton variant="ghost" label={t('resourcePackage.cancel')} disabled={busy()}
        onPress={() => props.onClose?.()} />
      <OcButton testID="build-package" variant="solid" label={t(busy() ? 'resourcePackage.building' : 'resourcePackage.build')}
        disabled={!canBuild()} onPress={() => { void submit(); }} />
    </View>}>
    <View style={{ flex: 1, flexDirection: 'row', gap: 16, minHeight: 0 }}>
      <OcPanel tone="surface" border="default" padding="md" fill style={{ flex: 1, minWidth: 0 }}>
        <View style={{ gap: 8, flex: 1, minHeight: 0 }}>
          <OcText bold>{t('resourcePackage.contents')}</OcText>
          <OcTree data={collection()} selectedKeys={cursor()} expandedKeys={expanded()}
            selectionMode="single" fill actionVisibility="always"
            onSelectionChange={e => cursor.set(e.selectedKeys)}
            onExpansionChange={e => {
              const next = new Set(expanded());
              if (e.expanded) next.add(e.key); else next.delete(e.key);
              expanded.set([...next]);
            }}
            onAction={e => { if (e.actionKey === 'builder.toggle') toggle(e.key); }} />
        </View>
      </OcPanel>
      <View style={{ width: 300, flexShrink: 0, gap: 12 }}>
        {field(t('resourcePackage.name'), name, name.set, true)}
        {field(t('resourcePackage.displayName'), title, title.set)}
        {field(t('resourcePackage.author'), author, author.set, true)}
        {field(t('resourcePackage.version'), version, version.set, true)}
        {field(t('resourcePackage.cover'), () => props.coverLabel ?? t('resourcePackage.coverNone'), () => {}, false, true)}
        <OcPanel tone="surface" border="default" padding="sm">
          <View style={{ gap: 4 }}>
            <OcText bold size="sm">{t('resourcePackage.packagePreview')}</OcText>
            <OcText tone="muted" size="xs">{t('resourcePackage.packagePreviewDescription')}</OcText>
            {counts().map(c => <View style={{ flexDirection: 'row' }}>
              <View style={{ flex: 1 }}><OcText size="sm">{t(groupTitleKey[c.group])}</OcText></View>
              <OcText size="sm" mono>{String(c.count)}</OcText>
            </View>)}
            {coordinate() ? <OcText size="xs" mono tone="muted">
              {formatPackageCoordinate(coordinate() ?? { author: '', name: '', version: '' })}
            </OcText> : null}
          </View>
        </OcPanel>
        <OcText tone="muted" size="xs">{t('resourcePackage.identityHint')}</OcText>
        {props.error || localError() ? <OcText tone="danger" size="sm">{props.error || localError()}</OcText> : null}
        {progress() ? <OcProgressBar value={progress()!.done} max={progress()!.total}
          text={`${progress()!.done}/${progress()!.total}`} /> : null}
      </View>
    </View>
  </OcDialog>;
}
