import { t } from '../../foundation/i18n';
import { PageStack, SectionCard, SelectRow, SliderRow, SwitchRow } from './rows';
import type { SettingsPageProps } from './rows';

export function WorkspacePage(props: SettingsPageProps) {
  return (
    <PageStack>
      <SectionCard title={t('settings.cards.saveAndHistory')} icon="mdiHistory" testID="settings-workspace-save">
        <SwitchRow
          title={t('settings.fields.autoSave')} description={t('settings.descriptions.autoSave')}
          rowKey="autoSave" focusKey={props.focusKey} checked={props.value.autoSave}
          onChange={b => props.patch({ autoSave: b })}
        />
        <SliderRow
          title={t('settings.fields.autoSaveInterval')} rowKey="autoSaveIntervalSeconds" focusKey={props.focusKey}
          value={props.value.autoSaveIntervalSeconds} min={5} max={300} step={1} ticks={[5, 15, 30, 60, 120, 300]}
          valueText={String(props.value.autoSaveIntervalSeconds) + t('settings.values.seconds')}
          onChange={n => props.patch({ autoSaveIntervalSeconds: n })}
        />
        <SliderRow
          title={t('settings.fields.historyEntryLimit')}
          description={t('settings.descriptions.historyEntryLimit')}
          rowKey="historyEntryLimit" focusKey={props.focusKey} value={props.value.historyEntryLimit}
          min={10} max={1000} step={10} ticks={[10, 50, 100, 250, 500, 1000]}
          valueText={String(props.value.historyEntryLimit) + t('settings.values.historyEntries')}
          onChange={n => props.patch({ historyEntryLimit: n })}
        />
      </SectionCard>

      <SectionCard title={t('settings.cards.fileTree')} icon="mdiFileTreeOutline" testID="settings-workspace-filetree"
        actions={[{ key: 'project-workspace.reset', title: t('settings.actions.resetProjectWorkspace'),
          icon: 'mdiRestart', disabled: !props.ports?.projectOpen || !props.ports.onResetProjectWorkspace }]}
        onAction={() => { if (props.ports?.projectOpen) props.ports.onResetProjectWorkspace?.(); }}>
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
        <SwitchRow
          title={t('settings.fields.hideDotFiles')} description={t('settings.descriptions.hideDotFiles')}
          rowKey="hideDotFiles" focusKey={props.focusKey} checked={props.value.hideDotFiles}
          onChange={b => props.patch({ hideDotFiles: b })}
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
    </PageStack>
  );
}
