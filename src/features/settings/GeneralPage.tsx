import { signal, View } from 'nsh';
import { setLocale, t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { langText, PageStack, SectionCard, SelectRow, SettingRow, SliderRow, SwitchRow, TextRow } from './rows';
import type { SettingsPageProps } from './rows';
import type { SettingsLanguage } from './model';

export function GeneralPage(props: SettingsPageProps) {
  const theme = useOcTheme();
  const folderDraft = signal('');
  const kind = (zh: string, en: string) => langText(props.value, zh, en);
  const localeOptions = [
    { value: 'system', label: t('settings.values.systemLanguage') },
    { value: 'zh-CN', label: '简体中文（zh-CN）' },
    { value: 'en-US', label: 'English (en-US)' },
    ...(props.ports?.locales ?? []).map(o => ({
      value: o.id,
      label: o.label + (o.missing ? ' ' + t('settings.values.localeFileMissing') : ''),
    })),
  ];
  const setLanguage = (id: string) => {
    if (id === 'zh-CN' || id === 'en-US') setLocale(id);
    props.patch({ language: id as SettingsLanguage });
  };
  const addFolder = () => {
    const folder = folderDraft().trim();
    if (!folder || props.value.watchedFolders.includes(folder)) return;
    folderDraft.set('');
    props.patch({ watchedFolders: [...props.value.watchedFolders, folder] });
  };
  return (
    <PageStack>
      <SectionCard title={t('settings.cards.interface')} icon="mdiCogOutline" testID="settings-general-interface">
        <SelectRow
          title={t('settings.fields.language')} description={t('settings.descriptions.language')}
          rowKey="language" focusKey={props.focusKey} options={localeOptions} modelValue={props.value.language}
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
        <SwitchRow
          title={t('settings.fields.dragHints')} description={t('settings.descriptions.dragHints')}
          rowKey="dragHints" focusKey={props.focusKey} checked={props.value.dragHints}
          onChange={b => props.patch({ dragHints: b })}
        />
      </SectionCard>

      <SectionCard title={kind('启动与监视', 'Startup & watchers')} icon="mdiFolderOpen" testID="settings-general-startup">
        <SwitchRow
          title={kind('启动时重新打开上次的项目', 'Reopen last project on startup')}
          rowKey="reopenLastProject" focusKey={props.focusKey} checked={props.value.reopenLastProject}
          onChange={reopenLastProject => props.patch({ reopenLastProject })}
        />
        <SwitchRow
          title={kind('开机自启', 'Launch on startup')}
          description={kind('登录系统时自动启动 OpenCard。', 'Start OpenCard when you sign in.')}
          rowKey="launchOnStartup" focusKey={props.focusKey} checked={props.value.launchOnStartup}
          onChange={b => props.patch({ launchOnStartup: b })}
        />
        <SwitchRow
          title={kind('监视文件变化', 'Watch files for changes')}
          description={kind('外部修改文件时自动重新加载。', 'Reload files changed outside the app.')}
          rowKey="watchFiles" focusKey={props.focusKey} checked={props.value.watchFiles}
          onChange={b => props.patch({ watchFiles: b })}
        />
        <TextRow
          title={kind('监视文件夹', 'Watched folders')} rowKey="watchedFolders" focusKey={props.focusKey}
          value={folderDraft()} placeholder={kind('输入文件夹路径后回车添加', 'Type a folder path and press Enter')}
          onChange={s => { folderDraft.set(s); }} onSubmit={addFolder}
        />
        <View style={{ flexDirection: 'row', gap: theme.number('space-xs'), paddingVertical: theme.number('space-sm') }}>
          <OcButton size="sm" variant="outline" icon="mdiPlus" label={kind('添加文件夹', 'Add folder')}
            disabled={!folderDraft().trim()} onPress={addFolder} />
          <OcButton size="sm" variant="ghost" icon="mdiRefresh" label={t('settings.actions.refreshLocales')}
            disabled={!props.ports?.onRefreshLocales} onPress={() => props.ports?.onRefreshLocales?.()} />
          <OcButton size="sm" variant="ghost" icon="mdiFolderOpen" label={t('settings.actions.openLocaleFolder')}
            disabled={!props.ports?.onOpenLocaleFolder} onPress={() => props.ports?.onOpenLocaleFolder?.()} />
        </View>
        {props.value.watchedFolders.map(folder => (
          <View style={{
            flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'),
            paddingVertical: theme.number('space-2xs'),
          }}>
            <View style={{ flex: 1, minWidth: 0 }}><OcText mono truncate>{folder}</OcText></View>
            <OcButton size="sm" variant="ghost" iconOnly icon="mdiTrashCanOutline"
              label={kind('移除', 'Remove')} accessibilityLabel={kind('移除', 'Remove') + ' ' + folder}
              onPress={() => props.patch({
                watchedFolders: props.value.watchedFolders.filter(f => f !== folder),
              })} />
          </View>
        ))}
      </SectionCard>

      {props.ports?.seenTutorials && <SectionCard title={t('settings.cards.tutorials')} icon="mdiSchoolOutline">
        <SettingRow title={t('settings.fields.seenTutorials')} description={t('settings.descriptions.seenTutorials')}
          rowKey="seenTutorials" focusKey={props.focusKey} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.number('space-xs') }}>
          {props.ports.seenTutorials.map(item => <OcButton size="sm" icon="mdiClose" variant="soft"
            label={item.title} disabled={!props.ports?.forgetTutorial} onPress={() => props.ports?.forgetTutorial?.(item.id)} />)}
        </View>
      </SectionCard>}
      <SectionCard title={t('settings.cards.updates')} icon="mdiDownload" testID="settings-general-updates">
        <SwitchRow
          title={t('settings.fields.showReleaseNotesAfterUpdate')}
          rowKey="showReleaseNotesAfterUpdate" focusKey={props.focusKey} checked={props.value.showReleaseNotesAfterUpdate}
          onChange={b => props.patch({ showReleaseNotesAfterUpdate: b })}
        />
      </SectionCard>

      <SectionCard title={t('settings.cards.exporting')} icon="mdiExport" testID="settings-general-exporting">
        <SwitchRow
          title={t('settings.fields.openCdeWorkbookAfterExport')}
          description={t('settings.descriptions.openCdeWorkbookAfterExport')}
          rowKey="openCdeWorkbookAfterExport" focusKey={props.focusKey} checked={props.value.openCdeWorkbookAfterExport}
          onChange={b => props.patch({ openCdeWorkbookAfterExport: b })}
        />
      </SectionCard>
    </PageStack>
  );
}
