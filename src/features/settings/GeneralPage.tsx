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
      <SectionCard title={t('settings.cards.interface')} icon="mdiRulerSquare" testID="settings-general-interface"
        actions={[
          { key: 'locale.refresh', title: t('settings.actions.refreshLocales'), icon: 'mdiRefresh' },
          { key: 'locale-folder.open', title: t('settings.actions.openLocaleFolder'), icon: 'mdiFolderOpen' },
        ]}
        onAction={({ key }) => key === 'locale.refresh' ? props.ports?.onRefreshLocales?.() : props.ports?.onOpenLocaleFolder?.()}>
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
          ticks={[1, 2, 4, 8, 16, 32, 64, 128, 256, 512]}
          onChange={n => props.patch({ titleBarNoticeHistoryLimit: n })}
        />
        <SwitchRow
          title={t('settings.fields.dragHints')} description={t('settings.descriptions.dragHints')}
          rowKey="dragHints" focusKey={props.focusKey} checked={props.value.dragHints}
          onChange={b => props.patch({ dragHints: b })}
        />
      </SectionCard>
      <SectionCard title={t('settings.cards.tips')} icon="mdiLightbulbOnOutline">
        <SwitchRow
          title={t('settings.fields.tipsEnabled')} rowKey="tipsEnabled" focusKey={props.focusKey}
          checked={props.value.tipsEnabled} onChange={b => props.patch({ tipsEnabled: b })}
        />
        <SliderRow
          title={t('settings.fields.tipsInterval')} description={t('settings.descriptions.tipsInterval')}
          rowKey="tipsIntervalMinutes" focusKey={props.focusKey} value={props.value.tipsIntervalMinutes}
          min={1} max={120} ticks={[1, 2, 5, 10, 15, 30, 60, 120]}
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
      {props.ports?.seenTutorials && <SectionCard title={t('settings.cards.tutorials')}>
        <SettingRow title={t('settings.fields.seenTutorials')} description={t('settings.descriptions.seenTutorials')}
          rowKey="seenTutorials" focusKey={props.focusKey}>
          <View style={{ width: 220, flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 4, minHeight: 28,
            borderRadius: theme.number('radius-control'), borderWidth: 1, borderColor: theme.color('border-default') }}>
            {props.ports.seenTutorials.map(item => <OcButton size="sm" icon="mdiClose" iconSide="right" variant="soft"
              label={item.title} disabled={!props.ports?.forgetTutorial} onPress={() => props.ports?.forgetTutorial?.(item.id)} />)}
          </View>
        </SettingRow>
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
          min={1} max={128} ticks={[1, 8, 16, 32, 64, 128]} onChange={n => props.patch({ customBlockMaxDepth: n })}
        />
        <SliderRow
          title={t('settings.fields.customBlockMaxNodes')}
          description={t('settings.descriptions.customBlockMaxNodes')}
          rowKey="customBlockMaxNodes" focusKey={props.focusKey} value={props.value.customBlockMaxNodes}
          min={1000} max={100000} step={1000} ticks={[1000, 10000, 25000, 50000, 100000]}
          onChange={n => props.patch({ customBlockMaxNodes: n })}
        />
      </SectionCard>
      <StoragePage {...props} />
      <NetworkPage {...props} />
    </PageStack>
  );
}
