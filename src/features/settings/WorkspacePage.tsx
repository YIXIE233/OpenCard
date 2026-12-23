import { View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { langText, PageStack, SectionCard, SelectRow, SliderRow, SwitchRow } from './rows';
import type { SettingsPageProps } from './rows';

export function WorkspacePage(props: SettingsPageProps) {
  const theme = useOcTheme();
  const projectOpen = props.ports?.projectOpen === true;
  const kind = (zh: string, en: string) => langText(props.value, zh, en);
  return (
    <PageStack>
      <SectionCard title={t('settings.cards.projectStructure')} icon="mdiFileTreeOutline" testID="settings-workspace-project">
        <View style={{ flexDirection: 'column', gap: theme.number('space-sm') }}>
          <OcText tone="muted">
            {projectOpen ? kind('当前项目会适配到本版本的数据结构。', 'The current project will be adapted to this version.')
              : kind('打开项目后可执行适配。', 'Open a project to adapt it.')}
          </OcText>
          <View>
            <OcButton size="sm" variant="outline" icon="mdiRefresh" label={t('settings.actions.adaptProject')}
              disabled={!projectOpen} onPress={() => props.ports?.onAdaptProject?.()} />
          </View>
        </View>
      </SectionCard>

      <SectionCard title={t('settings.cards.saveAndHistory')} icon="mdiHistory" testID="settings-workspace-save">
        <SwitchRow
          title={t('settings.fields.autoSave')} description={t('settings.descriptions.autoSave')}
          rowKey="autoSave" focusKey={props.focusKey} checked={props.value.autoSave}
          onChange={b => props.patch({ autoSave: b })}
        />
        <SliderRow
          title={t('settings.fields.autoSaveInterval')} rowKey="autoSaveIntervalSeconds" focusKey={props.focusKey}
          value={props.value.autoSaveIntervalSeconds} min={5} max={300} step={5} disabled={!props.value.autoSave}
          valueText={String(props.value.autoSaveIntervalSeconds) + t('settings.values.seconds')}
          onChange={n => props.patch({ autoSaveIntervalSeconds: n })}
        />
        <SliderRow
          title={t('settings.fields.historyEntryLimit')}
          description={t('settings.descriptions.historyEntryLimit')}
          rowKey="historyEntryLimit" focusKey={props.focusKey} value={props.value.historyEntryLimit}
          min={10} max={1000} step={10}
          valueText={String(props.value.historyEntryLimit) + t('settings.values.historyEntries')}
          onChange={n => props.patch({ historyEntryLimit: n })}
        />
      </SectionCard>

      <SectionCard title={t('settings.cards.fileTree')} icon="mdiFolderOpen" testID="settings-workspace-filetree">
        <SwitchRow
          title={t('settings.fields.hideDotFiles')} description={t('settings.descriptions.hideDotFiles')}
          rowKey="hideDotFiles" focusKey={props.focusKey} checked={props.value.hideDotFiles}
          onChange={b => props.patch({ hideDotFiles: b })}
        />
        <SwitchRow
          title={kind('欢迎页背景', 'Welcome background')} rowKey="showWelcomeBackground" focusKey={props.focusKey}
          checked={props.value.showWelcomeBackground} onChange={b => props.patch({ showWelcomeBackground: b })}
        />
        <SelectRow
          title={t('settings.fields.structureTreeSelectionBehavior')}
          description={t('settings.descriptions.structureTreeSelectionBehavior')}
          rowKey="structureTreeSelectionBehavior" focusKey={props.focusKey}
          modelValue={props.value.structureTreeSelectionBehavior}
          options={[
            { value: 'expand-exclusive', label: t('settings.values.expandExclusive') },
            { value: 'expand', label: t('settings.values.expand') },
            { value: 'none', label: t('settings.values.noAutoExpand') },
          ]}
          onChange={s => props.patch({
            structureTreeSelectionBehavior: s as typeof props.value.structureTreeSelectionBehavior,
          })}
        />
        <SwitchRow
          title={t('settings.fields.structureTreeScrollToSelection')}
          description={t('settings.descriptions.structureTreeScrollToSelection')}
          rowKey="structureTreeScrollToSelection" focusKey={props.focusKey} checked={props.value.structureTreeScrollToSelection}
          onChange={b => props.patch({ structureTreeScrollToSelection: b })}
        />
        <View style={{ paddingTop: theme.number('space-sm') }}>
          <OcButton size="sm" variant="ghost" icon="mdiRestart" label={t('settings.actions.resetProjectWorkspace')}
            disabled={!projectOpen} onPress={() => props.ports?.onResetProjectWorkspace?.()} />
        </View>
      </SectionCard>

      <SectionCard title={t('settings.cards.dataTable')} icon="mdiTableLarge" testID="settings-workspace-datatable">
        <SelectRow
          title={t('settings.fields.dataTableFieldMenuMode')}
          description={t('settings.descriptions.dataTableFieldMenuMode')}
          rowKey="dataTableFieldMenuMode" focusKey={props.focusKey} modelValue={props.value.dataTableFieldMenuMode}
          options={[
            { value: 'category', label: t('settings.values.fieldMenuCategory') },
            { value: 'expanded', label: t('settings.values.fieldMenuExpanded') },
          ]}
          onChange={s => props.patch({ dataTableFieldMenuMode: s as typeof props.value.dataTableFieldMenuMode })}
        />
      </SectionCard>

      <SectionCard title={t('settings.cards.canvasAssist')} icon="mdiArtboard" testID="settings-workspace-canvas">
        <SelectRow
          title={t('settings.fields.cdeDotGridSpacingMm')}
          description={t('settings.descriptions.cdeDotGridSpacingMm')}
          rowKey="cdeDotGridSpacingMm" focusKey={props.focusKey} modelValue={String(props.value.cdeDotGridSpacingMm)}
          options={[
            { value: '0', label: t('settings.values.cdeDotGridSpacingMm.off') },
            { value: '2.5', label: t('settings.values.cdeDotGridSpacingMm.compact') },
            { value: '5', label: t('settings.values.cdeDotGridSpacingMm.default') },
            { value: '10', label: t('settings.values.cdeDotGridSpacingMm.loose') },
          ]}
          onChange={s => props.patch({ cdeDotGridSpacingMm: Number(s) })}
        />
        <SwitchRow
          title={t('settings.fields.showSelectionPositionOnMove')}
          description={t('settings.descriptions.showSelectionPositionOnMove')}
          rowKey="showSelectionPositionOnMove" focusKey={props.focusKey} checked={props.value.showSelectionPositionOnMove}
          onChange={b => props.patch({ showSelectionPositionOnMove: b })}
        />
        <SwitchRow
          title={t('settings.fields.showSelectionSizeOnResize')}
          description={t('settings.descriptions.showSelectionSizeOnResize')}
          rowKey="showSelectionSizeOnResize" focusKey={props.focusKey} checked={props.value.showSelectionSizeOnResize}
          onChange={b => props.patch({ showSelectionSizeOnResize: b })}
        />
        <SwitchRow
          title={t('settings.fields.alignmentSnappingEnabledByDefault')}
          description={t('settings.descriptions.alignmentSnappingEnabledByDefault')}
          rowKey="alignmentSnappingEnabledByDefault" focusKey={props.focusKey}
          checked={props.value.alignmentSnappingEnabledByDefault}
          onChange={b => props.patch({ alignmentSnappingEnabledByDefault: b })}
        />
      </SectionCard>

      <SectionCard title={t('settings.cards.rendering')} icon="mdiToyBrickOutline" testID="settings-workspace-rendering">
        <SliderRow
          title={t('settings.fields.customBlockMaxDepth')}
          description={t('settings.descriptions.customBlockMaxDepth')}
          rowKey="customBlockMaxDepth" focusKey={props.focusKey} value={props.value.customBlockMaxDepth}
          min={1} max={128} onChange={n => props.patch({ customBlockMaxDepth: n })}
        />
        <SliderRow
          title={t('settings.fields.customBlockMaxNodes')}
          description={t('settings.descriptions.customBlockMaxNodes')}
          rowKey="customBlockMaxNodes" focusKey={props.focusKey} value={props.value.customBlockMaxNodes}
          min={1000} max={100000} step={1000}
          onChange={n => props.patch({ customBlockMaxNodes: n })}
        />
      </SectionCard>
    </PageStack>
  );
}
