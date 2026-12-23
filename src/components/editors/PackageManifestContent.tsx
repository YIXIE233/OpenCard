import { effect, linkedSignal, View } from 'nsh';
import { OcNativeImage } from 'opencard-native';
import type { JSX } from 'nsh';
import { OcButton } from '../base/OcButton';
import { OcEmpty } from '../base/OcEmpty';
import { OcPanel } from '../base/OcPanel';
import { OcText } from '../base/OcText';
import { t } from '../../foundation/i18n';
import { OcCard } from '../standard/OcCard';
import { OcCover } from '../standard/OcCover';
import { coverMimeType, formatPackageCoordinate } from './PackageModel';
import type {
  PackageArchiveProjection, PackageManifestIntent, PackagePort,
} from './PackageModel';

export interface PackageManifestContentProps {
  /** Read-only archive projection from the native side. */
  archive?: PackageArchiveProjection | null;
  /** Archive path used with `port.inspectPackage` when no archive is given. */
  path?: string;
  port?: PackagePort;
  compact?: boolean;
  onIntent?: (intent: PackageManifestIntent) => void;
  onCoordinateChange?: (coordinateText: string) => void;
}

function Row(props: {
  label: string; value: string; mono?: boolean;
  onCopy?: () => void;
}) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    <View style={{ width: 120, flexShrink: 0 }}>
      <OcText tone="muted" size="sm">{props.label}</OcText>
    </View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <OcText size="sm" mono={props.mono === true} truncate>{props.value}</OcText>
    </View>
    {props.onCopy ? <OcButton variant="ghost" size="sm" icon={'mdiContentCopy'}
      iconOnly label={t('packageManifest.copyRow', { label: props.label, value: props.value })}
      onPress={() => props.onCopy?.()} /> : null}
  </View>;
}

export function PackageManifestContent(props: PackageManifestContentProps) {
  const loaded = linkedSignal<PackageArchiveProjection | null>(() => { void props.path; void props.archive; return null; });
  const archive = () => props.archive ?? loaded();
  const coverSrc = linkedSignal<string | number | null>(() => archive()?.coverSrc ?? null);
  const cover = () => {
    const value = coverSrc();
    return typeof value === 'number' ? <OcNativeImage frame={value} style={{ flex: 1 }} />
      : <OcCover visual={{ type: 'image', src: value ?? '', label: t('packageManifest.cover') }} />;
  };

  effect(() => {
    const path = props.path;
    if (props.archive || !path || !props.port?.inspectPackage) return;
    let stale = false;
    props.port.inspectPackage(path).then(next => {
      if (!stale) loaded.set(next);
    }).catch(() => { if (!stale) loaded.set(null); });
    return () => { stale = true; };
  });

  effect(() => {
    const current = archive();
    const coord = current?.coordinate;
    props.onCoordinateChange?.(coord ? formatPackageCoordinate(coord) : '');
  });

  effect(() => {
    const current = archive();
    if (!current) return;
    if (current.coverSrc !== undefined) return;
    const coverPath = current.manifest?.cover ?? current.coverPath;
    if (!coverPath || !props.port?.readCover) return;
    let stale = false;
    props.port.readCover(current.archivePath, coverMimeType(coverPath)).then(src => {
      if (!stale) coverSrc.set(src);
    }).catch(() => { if (!stale) coverSrc.set(null); });
    return () => { stale = true; };
  });

  const copy = (text: string, label: string) => props.onIntent?.({ kind: 'copy-text', text, label });
  const render = (current: PackageArchiveProjection | null) => {
  const manifest = current?.manifest ?? null;
  if (!current || !manifest) {
    return <OcEmpty icon={'mdiPackageVariantClosed'}
      label={t('packageManifest.unavailable')} />;
  }
  const coordinate = current.coordinate ? formatPackageCoordinate(current.coordinate) : '';
  const fingerprint = current.fingerprint ?? '';
  const card = (key: string, icon: string, children: JSX.Element) => (
    <OcCard title={t(key)} icon={icon} variant={props.compact ? 'plain' : 'surface'}>
      {children}
    </OcCard>
  );
  const namedList = (
    items: readonly { key: string; title: string }[], emptyKey: string,
  ) => items.length === 0
    ? <OcEmpty size="caption" label={t(emptyKey)} />
    : <View style={{ gap: 6 }}>
      {items.map(item => <Row label={item.title} value={item.key} mono />)}
    </View>;
  const countedList = (
    items: readonly { key: string; title: string; count: number }[], emptyKey: string,
  ) => items.length === 0
    ? <OcEmpty size="caption" label={t(emptyKey)} />
    : <View style={{ gap: 6 }}>
      {items.map(item => <Row label={item.title}
        value={t('packageManifest.iconCount', { count: item.count })} />)}
    </View>;

  return <View style={{ gap: 12 }}>
    {coverSrc() ? <View style={{ height: 160 }}>
      {cover()}
    </View> : null}
    {card('packageManifest.information', 'mdiPackageVariantClosed',
      <View style={{ gap: 8 }}>
        <Row label={t('packageManifest.coordinate')} value={coordinate} mono
          onCopy={() => copy(coordinate, t('packageManifest.coordinate'))} />
        <Row label={t('packageManifest.name')} value={manifest.title} />
        <Row label={t('packageManifest.fingerprint')} value={fingerprint} mono
          onCopy={() => copy(fingerprint, t('packageManifest.fingerprint'))} />
      </View>)}
    {card('packageManifest.fonts', 'mdiFormatText',
      namedList(manifest.public.fonts, 'packageManifest.noFonts'))}
    {card('packageManifest.iconSeries', 'mdiStickerEmoji',
      countedList(manifest.public.iconSeries, 'packageManifest.noIconSeries'))}
    {card('packageManifest.blocks', 'mdiToyBrickOutline',
      countedList(manifest.public.blockCollections, 'packageManifest.noBlocks'))}
    {props.compact ? null : <OcPanel tone="transparent" padding="none">
      <OcText tone="muted" size="xs" mono>{current.archivePath}</OcText>
    </OcPanel>}
  </View>;
  };
  return <View>{render(archive())}</View>;
}
