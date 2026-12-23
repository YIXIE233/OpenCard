import { effect, signal, View } from 'nsh';
import type { ViewProps } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcEmpty } from '../base/OcEmpty';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import { OcSwitch } from '../base/OcSwitch';
import { OcPanel } from '../base/OcPanel';
import type { OcActionDefinition } from '../standard/actionTypes';
import { OcOptionGroup } from '../standard/OcOptionGroup';
import { OcSelect } from '../standard/OcSelect';
import { OcTree } from '../standard/OcTree';
import type { OcNode, OcNodeCollection } from '../standard/ocNode';
import {
  applyProjectIconProperty,
  createProjectIconPropertyProjection,
  findProjectIconKeyConflicts,
  projectIconIdentity,
} from './ProjectIconModel';
import type {
  ProjectIcon,
  ProjectIconCatalogEntry,
  ProjectIconIntent,
  ProjectIconKeyConflict,
  ProjectIconNavigationToken,
  ProjectIconPropertyField,
  ProjectIconSeries,
} from './ProjectIconModel';
import { ProjectIconPreview } from './ProjectIconPreview';
import { ProjectIconSetSettingsDialog } from './ProjectIconSetSettingsDialog';
import { ProjectIconSetWorkspace } from './ProjectIconSetWorkspace';

export const PROJECT_ICON_ADD_ICONS_ACTION_KEY = 'project-icon-workbench.add-icons';

export interface ProjectIconRegistryWorkbenchProps {
  series?: readonly ProjectIconSeries[];
  /** Host catalog projection; when absent, entries are built from resolveAssetSrc. */
  entries?: readonly ProjectIconCatalogEntry[];
  resolveAssetSrc?: (source: string) => string;
  importBusy?: boolean;
  leadingActions?: readonly OcActionDefinition[];
  navigationRequest?: ProjectIconNavigationToken | null;
  testID?: string;
  style?: ViewProps['style'];
  onUpdateSeries?: (series: readonly ProjectIconSeries[]) => void;
  onKeyConflicts?: (conflicts: readonly ProjectIconKeyConflict[]) => void;
  onRemoveSeries?: (seriesKey: string) => void;
  onAddIcons?: (seriesKey: string) => void;
  onLeadingAction?: (actionKey: string) => void;
  onIntent?: (intent: ProjectIconIntent) => void;
}

const TILE_SIZES = [
  { value: 72, labelKey: 'projectConfig.icons.tileSizes.small' },
  { value: 104, labelKey: 'projectConfig.icons.tileSizes.medium' },
  { value: 152, labelKey: 'projectConfig.icons.tileSizes.large' },
] as const;

const CATEGORY_LABELS: Record<ProjectIconPropertyField['category'], string> = {
  identity: 'projectConfig.icons.identity',
  file: 'projectConfig.icons.file',
  appearance: 'projectConfig.icons.appearance',
  crop: 'projectConfig.icons.cropTitle',
};

/**
 * Three-pane icon registry workbench (port of ProjectIconRegistryWorkbench.vue):
 * series tree, tile workspace with filter/tile-size append row, inspector
 * preview, and a bottom property panel projected by ProjectIconModel.
 */
export function ProjectIconRegistryWorkbench(props: ProjectIconRegistryWorkbenchProps) {
  const theme = useOcTheme();
  const selectedKey = signal<string | null>(null);
  const selections = signal<Readonly<Record<string, readonly number[]>>>({});
  const filterQuery = signal('');
  const tileSize = signal(104);
  const settingsIndex = signal<number | null>(null);
  let lastConflictsJson = '';
  let lastNavigationJson = '';

  const emit = (intent: ProjectIconIntent) => props.onIntent?.(intent);
  const seriesList = (): readonly ProjectIconSeries[] => props.series ?? [];

  const selectedIndex = (): number => {
    const list = seriesList();
    const found = list.findIndex(s => s.key === selectedKey());
    return found >= 0 ? found : (list.length > 0 ? 0 : -1);
  };
  const selectedSeries = (): ProjectIconSeries | null => {
    const index = selectedIndex();
    return index >= 0 ? seriesList()[index]! : null;
  };
  const entriesFor = (series: ProjectIconSeries): ProjectIconCatalogEntry[] => {
    if (props.entries) return props.entries.filter(e => e.seriesKey === series.key);
    if (!props.resolveAssetSrc) return [];
    const resolve = props.resolveAssetSrc;
    return series.icons.map(icon => ({ ...icon, seriesKey: series.key, src: resolve(icon.source) }));
  };
  const entryFor = (series: ProjectIconSeries, icon: ProjectIcon): ProjectIconCatalogEntry | null =>
    entriesFor(series).find(e => projectIconIdentity(e.seriesKey, e.iconKey)
      === projectIconIdentity(series.key, icon.iconKey)) ?? null;
  const readSize = (series: ProjectIconSeries, icon: ProjectIcon) => {
    const entry = entryFor(series, icon);
    if (entry?.fileSize) return entry.fileSize;
    return icon.imageWidth && icon.imageHeight
      ? { width: icon.imageWidth, height: icon.imageHeight } : undefined;
  };
  const derivedSelection = (series: ProjectIconSeries): number[] => {
    const stored = (selections()[series.key] ?? [])
      .filter(i => Number.isInteger(i) && i >= 0 && i < series.icons.length);
    return stored.length > 0 ? stored : (series.icons.length > 0 ? [0] : []);
  };
  const setStoredSelection = (seriesKey: string, indexes: readonly number[]) => {
    selections.set({ ...selections(), [seriesKey]: indexes });
    emit({ type: 'icon-selection-changed', seriesKey, indexes });
  };
  const commitSeries = (next: ProjectIconSeries) => {
    const list = seriesList().map(s => (s.key === next.key ? next : s));
    props.onUpdateSeries?.(list);
    emit({ type: 'series-updated', series: list });
  };

  effect(() => {
    const conflicts = findProjectIconKeyConflicts(seriesList());
    const json = JSON.stringify(conflicts);
    if (json !== lastConflictsJson) {
      lastConflictsJson = json;
      props.onKeyConflicts?.(conflicts);
    }
  });

  effect(() => {
    const token = props.navigationRequest;
    if (!token) return;
    const json = JSON.stringify(token);
    if (json === lastNavigationJson) return;
    lastNavigationJson = json;
    const list = seriesList();
    const index = token.target.seriesIndex;
    const series = list[index];
    if (!series) return;
    selectedKey.set(series.key);
    emit({ type: 'series-selected', seriesKey: series.key });
    if (token.target.kind === 'series-key') settingsIndex.set(index);
    else setStoredSelection(series.key, [token.target.iconIndex]);
  });

  const handleLeading = (actionKey: string) => {
    if (actionKey === PROJECT_ICON_ADD_ICONS_ACTION_KEY) {
      const series = selectedSeries();
      if (!series) return;
      emit({ type: 'add-icons-requested', seriesKey: series.key });
      props.onAddIcons?.(series.key);
    } else {
      emit({ type: 'leading-action', actionKey });
      props.onLeadingAction?.(actionKey);
    }
  };

  const treeData = (): OcNodeCollection => {
    const list = seriesList();
    return {
      rootKeys: list.map((_, i) => 'series:' + i),
      items: new Map(list.map((series, i): [string, OcNode] => {
        const first = series.icons[0];
        const entry = first ? entryFor(series, first) : null;
        return ['series:' + i, {
          label: series.name,
          visual: entry && entry.src
            ? { type: 'image' as const, src: entry.src, fit: 'contain' as const, label: series.name }
            : { type: 'icon' as const, icon: 'mdiStickerEmoji' },
          tail: [
            t('projectConfig.icons.iconCount', { count: series.icons.length }),
            { key: 'configure', title: t('projectConfig.icons.configureIconSet'), icon: 'mdiCogOutline' },
            ...(props.onRemoveSeries ? [{
              key: 'remove', title: t('projectConfig.icons.removeSeries'),
              icon: 'mdiTrashCanOutline', iconTone: 'danger' as const,
            }] : []),
          ],
        }];
      })),
      children: new Map(),
    };
  };

  const handleTreeAction = (e: { key: string; actionKey: string }) => {
    if (!e.key.startsWith('series:')) return;
    const index = Number(e.key.slice('series:'.length));
    const series = seriesList()[index];
    if (!series) return;
    if (e.actionKey === 'configure') settingsIndex.set(index);
    else if (e.actionKey === 'remove') {
      emit({ type: 'series-remove-requested', seriesKey: series.key });
      props.onRemoveSeries?.(series.key);
    }
  };

  const applyProperty = (fieldKey: ProjectIconPropertyField['key'], value: unknown) => {
    const series = selectedSeries();
    if (!series) return;
    const targets = new Set(derivedSelection(series));
    let changed = false;
    const icons = series.icons.map(icon => {
      if (!targets.has(series.icons.indexOf(icon))) return icon;
      const next = applyProjectIconProperty(icon, fieldKey, value, readSize(series, icon));
      if (next !== icon) changed = true;
      return next;
    });
    if (changed) commitSeries({ ...series, icons });
  };

  const mixedText = () => t('propertyEditor.richText.mixed');

  const renderField = (field: ProjectIconPropertyField) => {
    const label = t(field.labelKey);
    if (field.readonly) {
      const value = field.mixed ? mixedText()
        : field.key === 'kind' ? t(String(field.value)) : String(field.value);
      return (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <OcText tone="muted" size="sm" style={{ width: 110 }}>{label}</OcText>
          <OcText size="sm">{value}</OcText>
        </View>
      );
    }
    if (field.options) {
      return (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <OcText tone="muted" size="sm" style={{ width: 110 }}>{label}</OcText>
          <OcSelect modelValue={field.mixed ? '' : String(field.value)}
            placeholder={field.mixed ? mixedText() : undefined}
            options={field.options.map(o => ({ value: o.value, label: t(o.labelKey) }))}
            onChange={v => applyProperty(field.key, v)} />
        </View>
      );
    }
    if (field.key === 'pixelated' || field.key === 'cropped') {
      return (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <OcSwitch checked={field.value === true || field.value === 'true'}
            label={label + (field.mixed ? ' (' + mixedText() + ')' : '')}
            onChange={v => applyProperty(field.key, v)} />
        </View>
      );
    }
    const numeric = field.min !== undefined;
    return (
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <OcText tone="muted" size="sm" style={{ width: 110 }}>{label}</OcText>
        <OcFieldInput value={String(field.value)} mono={field.key === 'iconKey' || numeric}
          placeholder={field.mixed ? mixedText() : undefined}
          onChange={v => applyProperty(field.key, numeric ? Number(v) : v)} />
      </View>
    );
  };

  const renderProperties = () => {
    const series = selectedSeries();
    if (!series) return null;
    const icons = derivedSelection(series).flatMap(i => {
      const icon = series.icons[i];
      return icon ? [icon] : [];
    });
    const projection = createProjectIconPropertyProjection(icons, icon => readSize(series, icon));
    if (!projection) return null;
    const categories = (Object.keys(CATEGORY_LABELS) as ProjectIconPropertyField['category'][])
      .map(category => ({
        category,
        fields: projection.fields.filter(f => f.category === category),
      }))
      .filter(g => g.fields.length > 0);
    return (
      <View testID="project-icon-property-panel" style={{ gap: 12, padding: theme.number('space-sm') }}>
        {categories.map(group => (
          <View style={{ gap: 6 }}>
            <OcText tone="muted" size="xs" bold>{t(CATEGORY_LABELS[group.category])}</OcText>
            {group.fields.map(field => renderField(field))}
          </View>
        ))}
      </View>
    );
  };

  const selection = () => selectedSeries() ? derivedSelection(selectedSeries()!) : [];
  const previewEntry = () => {
    const series = selectedSeries();
    const item = series?.icons[selection()[0] ?? -1];
    return series && item ? entryFor(series, item) : null;
  };
  const settingsSeries = () => settingsIndex() !== null ? seriesList()[settingsIndex()!] : undefined;
  const addIconsAction: OcActionDefinition = {
    key: PROJECT_ICON_ADD_ICONS_ACTION_KEY,
    title: t('projectConfig.icons.addIcons'),
    icon: 'mdiPlus',
  };

  return (
    <View testID={props.testID} style={[{ flex: 1, minHeight: 0 }, props.style]}>
      <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
        <View style={{ width: 260, flexShrink: 0, gap: 8, padding: theme.number('space-sm') }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(props.leadingActions ?? []).map(action => (
              <OcButton variant="ghost" size="sm" icon={action.icon}
                label={action.title ?? action.key} disabled={action.disabled}
                onPress={() => handleLeading(action.key)} />
            ))}
            <OcButton variant="ghost" size="sm" icon={addIconsAction.icon}
              label={addIconsAction.title} disabled={!!props.importBusy || !selectedSeries()}
              onPress={() => handleLeading(addIconsAction.key)} />
          </View>
          <OcTree data={treeData()} fill role="listbox" selectionMode="single"
            actionVisibility="always"
            actionOverflowTitle={t('projectConfig.icons.iconSetActions')}
            selectedKeys={selectedIndex() >= 0 ? ['series:' + selectedIndex()] : []}
            onSelectionChange={e => {
              const key = e.selectedKeys[0];
              if (!key || !key.startsWith('series:')) return;
              const next = seriesList()[Number(key.slice('series:'.length))];
              if (!next) return;
              selectedKey.set(next.key);
              emit({ type: 'series-selected', seriesKey: next.key });
            }}
            onAction={handleTreeAction} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 8, padding: theme.number('space-sm') }}>
          {selectedSeries()?.icons.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <OcFieldInput variant="plain" value={filterQuery()} style={{ flex: 1, minWidth: 96 }}
                placeholder={t('projectConfig.icons.filterPlaceholder')}
                accessibilityLabel={t('projectConfig.icons.filterPlaceholder')}
                onChange={v => { filterQuery.set(v); emit({ type: 'filter-changed', query: v }); }} />
              {filterQuery() ? (
                <OcButton variant="ghost" size="sm" iconOnly icon="mdiClose"
                  accessibilityLabel={t('projectConfig.icons.clearFilter')}
                  onPress={() => { filterQuery.set(''); emit({ type: 'filter-changed', query: '' }); }} />
              ) : null}
              <OcOptionGroup appearance="sliding-outline" size="sm"
                value={String(tileSize())}
                options={TILE_SIZES.map(o => ({ value: String(o.value), label: t(o.labelKey) }))}
                onChange={v => {
                  const next = Number(v);
                  if (Number.isFinite(next)) {
                    tileSize.set(next);
                    emit({ type: 'tile-size-changed', tileSize: next });
                  }
                }} />
            </View>
          ) : null}
          {selectedSeries() ? (
            <ProjectIconSetWorkspace series={selectedSeries()!} entries={entriesFor(selectedSeries()!)}
              selectedIconIndexes={selection()} filterQuery={filterQuery()} tileSize={tileSize()}
              onUpdateSeries={commitSeries}
              onUpdateSelectedIconIndexes={indexes => setStoredSelection(selectedSeries()!.key, indexes)} />
          ) : (
            <OcEmpty tone="muted" icon="mdiStickerEmoji" fill>
              {t('projectConfig.icons.noSeriesSelected')}
            </OcEmpty>
          )}
        </View>
        <View style={{ width: 300, flexShrink: 0, padding: theme.number('space-sm') }}>
          {selection().length > 1 ? (
            <OcEmpty tone="muted" icon="mdiStickerEmoji" fill>
              {t('projectConfig.icons.multiSelectionNote', { count: selection().length })}
            </OcEmpty>
          ) : previewEntry() ? (
            <ProjectIconPreview entry={previewEntry()!} style={{ flex: 1 }} />
          ) : (
            <OcEmpty tone="muted" icon="mdiStickerEmoji" fill>
              {t('projectConfig.icons.noIconSelected')}
            </OcEmpty>
          )}
        </View>
      </View>
      <OcPanel overflow="auto" style={{ maxHeight: 220 }}>
        {renderProperties()}
      </OcPanel>
      <ProjectIconSetSettingsDialog open={settingsIndex() !== null}
        name={settingsSeries()?.name} seriesKey={settingsSeries()?.key}
        onClose={() => settingsIndex.set(null)}
        onSubmit={request => {
          const index = settingsIndex();
          if (index === null) return;
          const target = seriesList()[index];
          if (target) commitSeries({ ...target, name: request.name });
          settingsIndex.set(null);
        }} />
    </View>
  );
}
