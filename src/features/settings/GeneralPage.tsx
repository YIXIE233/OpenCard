import { View } from 'nsh';
import { setLocale, t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { PageStack, SectionCard, SelectRow, SettingRow, SliderRow, SwitchRow } from './rows';
import type { SettingsPageProps } from './rows';
import type { SettingsLanguage } from './model';
import { NetworkPage, StoragePage } from './StorageNetworkPage';

export function GeneralPage(props: SettingsPageProps) {
  const theme = useOcTheme();
  const localeOptions = () => [
    { value: 'system', label: t('settings.values.systemLanguage') },
    { value: 'zh-CN', label: '简体中文（zh-CN）' },
    { value: 'en-US', label: 'English (en-US)' },
    ...(props.ports?.locales ?? []).map(o => ({
      value: o.id,
      label: o.label + (o.missing ? ' ' + t('settings.values.localeFileMissing') : ''),
    })),
  ];
  const setLanguage = (id: string) => {
    if (id !== 'system') setLocale(id);
    props.patch({ language: id as SettingsLanguage });
  };
  return (
    <PageStack>
      <SectionCard title={t('settings.cards.interface')} icon="mdiCogOutline" testID="settings-general-interface">
        <SelectRow
          title={t('settings.fields.language')} description={t('settings.descriptions.language')}
          rowKey="language" focusKey={props.focusKey} options={localeOptions()} modelValue={props.value.language}
          onChange={setLanguage}
        />
        <SliderRow
          title={t('settings.fields.titleBarNoticeHistoryLimit')}
          description={t('settings.descriptions.titleBarNoticeHistoryLimit')}
          rowKey="titleBarNoticeHistoryLimit" focusKey={props.focusKey} value={props.value.titleBarNoticeHistoryLimit}
          min={1} max={512} valueText={String(props.value.titleBarNoticeHistoryLimit) + t('settings.values.messages')}
          onChange={n => props.patch({ titleBarNoticeHistoryLimit: n })}
        />
        <SwitchRow
          title={t('settings.fields.dragHints')} description={t('settings.descriptions.dragHints')}
          rowKey="dragHints" focusKey={props.focusKey} checked={props.value.dragHints}
          onChange={b => props.patch({ dragHints: b })}
        />
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {props.ports?.onOpenLocaleFolder && <OcButton icon="mdiFolderOpenOutline" label={t('settings.actions.openLocaleFolder')}
            onPress={props.ports.onOpenLocaleFolder} />}
          {props.ports?.onRefreshLocales && <OcButton iconOnly icon="mdiRefresh" accessibilityLabel={t('settings.actions.refreshLocales')}
            onPress={props.ports.onRefreshLocales} />}
        </View>
      </SectionCard>
      <SectionCard title={t('settings.cards.tips')} icon="mdiLightbulbOutline">
        <SwitchRow
          title={t('settings.fields.tipsEnabled')} rowKey="tipsEnabled" focusKey={props.focusKey}
          checked={props.value.tipsEnabled} onChange={b => props.patch({ tipsEnabled: b })}
        />
        <SliderRow
          title={t('settings.fields.tipsInterval')} description={t('settings.descriptions.tipsInterval')}
          rowKey="tipsIntervalMinutes" focusKey={props.focusKey} value={props.value.tipsIntervalMinutes}
          min={1} max={120} disabled={!props.value.tipsEnabled}
          valueText={String(props.value.tipsIntervalMinutes) + t('settings.values.minutes')}
          onChange={n => props.patch({ tipsIntervalMinutes: n })}
        />
      </SectionCard>

      <SectionCard title={t('settings.cards.updates')} icon="mdiDownload" testID="settings-general-updates">
        <SwitchRow
          title={t('settings.fields.showReleaseNotesAfterUpdate')}
          rowKey="showReleaseNotesAfterUpdate" focusKey={props.focusKey} checked={props.value.showReleaseNotesAfterUpdate}
          onChange={b => props.patch({ showReleaseNotesAfterUpdate: b })}
        />
      </SectionCard>
      {props.ports?.seenTutorials && <SectionCard title={t('settings.cards.tutorials')} icon="mdiSchoolOutline">
        <SettingRow title={t('settings.fields.seenTutorials')} description={t('settings.descriptions.seenTutorials')}
          rowKey="seenTutorials" focusKey={props.focusKey} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.number('space-xs') }}>
          {props.ports.seenTutorials.map(item => <OcButton size="sm" icon="mdiClose" variant="soft"
            label={item.title} disabled={!props.ports?.forgetTutorial} onPress={() => props.ports?.forgetTutorial?.(item.id)} />)}
        </View>
      </SectionCard>}

      <SectionCard title={t('settings.cards.exporting')} icon="mdiExport" testID="settings-general-exporting">
        <SwitchRow
          title={t('settings.fields.openCdeWorkbookAfterExport')}
          description={t('settings.descriptions.openCdeWorkbookAfterExport')}
          rowKey="openCdeWorkbookAfterExport" focusKey={props.focusKey} checked={props.value.openCdeWorkbookAfterExport}
          onChange={b => props.patch({ openCdeWorkbookAfterExport: b })}
        />
      </SectionCard>
      <SectionCard title={t('settings.cards.rendering')} icon="mdiToyBrickOutline" testID="settings-general-rendering">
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
      <StoragePage {...props} />
      <NetworkPage {...props} />
    </PageStack>
  );
}
