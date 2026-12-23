import { computed, Image, Scroll, View } from 'nsh';
import type { PressEvent, ViewProps } from 'nsh';
import { t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcEmpty } from '../base/OcEmpty';
import { OcText } from '../base/OcText';
import { OcIcon } from '../base/OcIcon';
import { OcNodeTail } from '../standard/OcNodeTail';
import { resolveNodeSelection } from '../standard/ocNode';
import type { OcNodeAction } from '../standard/ocNode';
import {
  duplicateProjectIcon,
  moveProjectIcons,
  projectIconIdentity,
  removeProjectIcons,
} from './ProjectIconModel';
import type {
  ProjectIconCatalogEntry,
  ProjectIconMoveDirection,
  ProjectIconSeries,
} from './ProjectIconModel';

export interface ProjectIconSetWorkspaceProps {
  series: ProjectIconSeries;
  entries: readonly ProjectIconCatalogEntry[];
  selectedIconIndexes: readonly number[];
  filterQuery?: string;
  /** The media area is square, with the name and actions below it. */
  tileSize?: number;
  testID?: string;
  style?: ViewProps['style'];
  onUpdateSeries?: (series: ProjectIconSeries) => void;
  onUpdateSelectedIconIndexes?: (indexes: number[]) => void;
}

function validSelection(props: ProjectIconSetWorkspaceProps): number[] {
  return props.selectedIconIndexes.filter(index =>
    Number.isInteger(index) && index >= 0 && index < props.series.icons.length);
}

function filteredIndexes(props: ProjectIconSetWorkspaceProps): number[] {
  const query = (props.filterQuery ?? '').trim().toLocaleLowerCase();
  if (!query) return props.series.icons.map((_, index) => index);
  return props.series.icons.flatMap((icon, index) =>
    icon.name.toLocaleLowerCase().includes(query) || icon.iconKey.toLocaleLowerCase().includes(query)
      ? [index]
      : []);
}

function iconActions(props: ProjectIconSetWorkspaceProps, index: number): OcNodeAction[] {
  const atTop = index === 0;
  const atBottom = index === props.series.icons.length - 1;
  const boundary = (blocked: boolean, reasonKey: string) =>
    (blocked ? { disabled: true, disabledReason: t(reasonKey) } : {});
  return [{
    key: 'more',
    title: t('projectConfig.icons.iconActions'),
    icon: 'mdiDotsHorizontal',
    children: [
      { key: 'duplicate', title: t('projectConfig.icons.duplicateIcon'), icon: 'mdiNumeric2BoxMultipleOutline' },
      { key: 'move-top', title: t('projectConfig.icons.moveToTop'), icon: 'mdiFormatVerticalAlignTop',
        ...boundary(atTop, 'projectConfig.icons.alreadyAtTop') },
      { key: 'move-up', title: t('propertyEditor.arrays.moveUp'), icon: 'mdiArrowUp',
        ...boundary(atTop, 'projectConfig.icons.alreadyAtTop') },
      { key: 'move-down', title: t('propertyEditor.arrays.moveDown'), icon: 'mdiArrowDown',
        ...boundary(atBottom, 'projectConfig.icons.alreadyAtBottom') },
      { key: 'move-bottom', title: t('projectConfig.icons.moveToBottom'), icon: 'mdiFormatVerticalAlignBottom',
        ...boundary(atBottom, 'projectConfig.icons.alreadyAtBottom') },
      { key: 'delete', title: t('projectConfig.icons.removeIcon'), icon: 'mdiTrashCanOutline', iconTone: 'danger' },
    ],
  }];
}

/**
 * Tile album for one icon set (port of ProjectIconSetWorkspace.vue). Card
 * commands apply to the whole selection when the card is part of it.
 */
export function ProjectIconSetWorkspace(props: ProjectIconSetWorkspaceProps) {
  const theme = useOcTheme();
  const indexes = computed(() => filteredIndexes(props));
  const catalog = computed(() => new Map(props.entries.map(entry => [projectIconIdentity(entry.seriesKey, entry.iconKey), entry])));
  const size = () => Math.max(48, props.tileSize ?? 104);
  let anchor: string | null = null;
  const select = (index: number, e: PressEvent) => {
    const orderedEntries = indexes().map(i => ({ key: String(i), item: { label: props.series.icons[i]!.name } }));
    const result = resolveNodeSelection({
      mode: 'multiple', orderedEntries, indexByKey: new Map(orderedEntries.map((entry, i) => [entry.key, i])),
      selectedKeys: validSelection(props).map(String), triggerKey: String(index), anchorKey: anchor,
      toggle: e.modifiers.control || e.modifiers.platform, range: e.modifiers.shift,
    });
    if (!result) return;
    if (result.movesAnchor) anchor = String(index);
    props.onUpdateSelectedIconIndexes?.(result.selectedKeys.map(Number));
  };
  const media = (entry: ProjectIconCatalogEntry | undefined) => {
    if (!entry?.src) return <OcIcon name="mdiFileImageOutline" />;
    const crop = entry.crop;
    const file = entry.fileSize;
    const ratio = crop && file ? (size() - 12) / Math.max(1, crop.w, crop.h) : 1;
    const pixel = entry.pixelated ? 'pixelated' as const : 'auto' as const;
    if (crop && file) return <View style={{ width: crop.w * ratio, height: crop.h * ratio, overflow: 'hidden' }}>
      <Image src={entry.src} style={{ position: 'absolute', left: -crop.x * ratio, top: -crop.y * ratio,
        width: file.width * ratio, height: file.height * ratio, imageRendering: pixel }} />
    </View>;
    return <Image src={entry.src} style={{ width: size() - 12, height: size() - 12, objectFit: 'contain',
      tintColor: entry.tint === 'context' ? theme.staticColor('fg-default') : undefined, imageRendering: pixel }} />;
  };

  const actionTargets = (index: number): number[] => {
    const selected = validSelection(props);
    return selected.includes(index) ? selected : [index];
  };

  const applyResult = (result: { series: ProjectIconSeries; selection: number[] } | null) => {
    if (!result) return;
    props.onUpdateSelectedIconIndexes?.(result.selection);
    props.onUpdateSeries?.(result.series);
  };

  const handleAction = (e: { key: string; actionKey: string }) => {
    if (!e.key.startsWith('icon:')) return;
    const index = Number(e.key.slice('icon:'.length));
    if (!Number.isInteger(index)) return;
    if (e.actionKey === 'duplicate') {
      const duplicated = duplicateProjectIcon(props.series, index);
      if (duplicated === props.series) return;
      props.onUpdateSeries?.(duplicated);
      props.onUpdateSelectedIconIndexes?.([index + 1]);
    } else if (e.actionKey === 'delete') {
      applyResult(removeProjectIcons(props.series, actionTargets(index)));
    } else if (e.actionKey.startsWith('move-')) {
      const dir = e.actionKey.slice('move-'.length) as ProjectIconMoveDirection;
      applyResult(moveProjectIcons(props.series, actionTargets(index), dir));
    }
  };

  return (
    <View testID={props.testID} style={[{ flex: 1, minWidth: 0, minHeight: 0 }, props.style]}>
      {indexes().length === 0 ? <OcEmpty fill
        label={t(props.series.icons.length ? 'projectConfig.icons.noMatchingIcons' : 'projectConfig.icons.emptyIconList')} />
        : <Scroll style={{ flex: 1 }}>
          <View role="listbox" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.number('space-xs') }}>
            {indexes().map(index => {
              const icon = props.series.icons[index]!;
              const selected = () => props.selectedIconIndexes.includes(index);
              return <View role="option" focusable accessibilityLabel={icon.name} accessibilityState={{ selected: selected() }}
                testID={'icon-tile-' + index} onPress={event => select(index, event)}
                style={{ width: size(), borderRadius: theme.number('radius-control'), borderWidth: hairline(),
                  backgroundColor: theme.color(selected() ? 'bg-selected' : 'bg-block'),
                  borderColor: theme.color(selected() ? 'border-accent' : 'border-muted') }}>
                <View style={{ height: size(), alignItems: 'center', justifyContent: 'center' }}>
                  {media(catalog().get(projectIconIdentity(props.series.key, icon.iconKey)))}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}>
                  <OcText truncate size="xs" style={{ flex: 1 }}>{icon.name}</OcText>
                  <OcNodeTail tail={iconActions(props, index)} actionVisibility="always"
                    onAction={action => handleAction({ key: 'icon:' + index, actionKey: action.key })} />
                </View>
              </View>;
            })}
          </View>
        </Scroll>}
    </View>
  );
}
