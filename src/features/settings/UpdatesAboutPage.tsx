import { View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcEntryMotion } from '../../theme/OcMotion';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcPhaseImage } from '../../components/standard/OcPhaseImage';
import { EMBEDDED_RELEASE_NOTES, OPEN_CARD_VERSION, parseReleaseNotes } from './releaseNotes';
import { langText, PageStack, SectionCard, SwitchRow } from './rows';
import type { SettingsPageProps } from './rows';

export function UpdatesPage(props: SettingsPageProps) {
  const theme = useOcTheme();
  const kind = (zh: string, en: string) => langText(props.value, zh, en);
  const available = props.ports?.updateAvailableVersion;
  return (
    <PageStack>
      <SectionCard title={kind('软件更新', 'Software updates')} icon="mdiRocketLaunchOutline" testID="settings-updates">
        <View style={{ flexDirection: 'column', gap: theme.number('space-sm') }}>
          <OcText>
            {kind('当前版本', 'Current version') + ' '}
            <OcText numeric bold>{OPEN_CARD_VERSION}</OcText>
          </OcText>
          {available ? (
            <OcText>
              {kind('可更新到版本', 'Update available') + ' '}
              <OcText numeric bold>{available}</OcText>
            </OcText>
          ) : null}
          {props.ports?.updateMessage ? (
            <OcText size="sm" tone="muted">{props.ports.updateMessage}</OcText>
          ) : null}
          <View style={{ flexDirection: 'row', gap: theme.number('space-xs') }}>
            <OcButton size="sm" variant="outline" icon="mdiRefresh"
              label={props.ports?.checkingUpdates
                ? kind('正在检查…', 'Checking…') : kind('检查更新', 'Check for updates')}
              disabled={!props.ports?.onCheckUpdates || props.ports?.checkingUpdates === true}
              onPress={() => props.ports?.onCheckUpdates?.()} />
            {available ? (
              <OcButton size="sm" variant="solid" icon="mdiDownload"
                label={kind('下载并安装', 'Download & install')}
                onPress={() => props.ports?.onDownloadUpdate?.()} />
            ) : null}
          </View>
        </View>
        <SwitchRow
          title={kind('更新后展示版本说明', 'Show release notes after update')}
          rowKey="showReleaseNotesAfterUpdate" focusKey={props.focusKey} checked={props.value.showReleaseNotesAfterUpdate}
          onChange={b => props.patch({ showReleaseNotesAfterUpdate: b })}
        />
      </SectionCard>
    </PageStack>
  );
}

export function AboutPage(props: SettingsPageProps) {
  const theme = useOcTheme();
  const entry = useOcEntryMotion('about-content-enter');
  const sections = parseReleaseNotes(props.ports?.releaseNotes ?? EMBEDDED_RELEASE_NOTES);
  return (
    <View testID="settings-about" style={[{
      flexDirection: 'column', gap: theme.number('space-lg'), minWidth: 0,
    }, entry.style()]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-sm') }}>
        <OcPhaseImage logo alt="OpenCard" style={{ width: 64, height: 64 }} />
        <View>
          <OcPhaseImage logo={false} alt="OpenCard" durationMs={12000} direction="reverse" style={{ width: 135, height: 45 }} />
          <OcText>{t('app.about.version', { version: OPEN_CARD_VERSION })}</OcText>
        </View>
      </View>
      <OcText tone="muted">{t('app.about.description')}</OcText>
      <OcText tone="muted">{t('app.about.detail')}</OcText>

      <SectionCard title={t('app.about.releaseNotes')} icon="mdiLanguageMarkdownOutline" testID="settings-about-notes">
        <View style={{ flexDirection: 'column', gap: theme.number('space-md') }}>
          {sections.map(section => (
            <View style={{ flexDirection: 'column', gap: theme.number('space-2xs') }}>
              <OcText bold>{section.heading}</OcText>
              {section.items.map(item => (
                <OcText size="sm">{'- ' + item}</OcText>
              ))}
            </View>
          ))}
        </View>
      </SectionCard>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <OcText size="sm" tone="muted">{t('app.about.copyright')}</OcText>
        {props.ports?.onOpenExternal ? <>
          <OcButton size="sm" variant="outline" icon="mdiPencilOutline" label={t('app.menu.sendFeedback')}
            onPress={() => props.ports?.onOpenExternal?.('feedback')} />
          <OcButton size="sm" variant="outline" icon="mdiFormatListBulletedSquare" label={t('app.menu.viewFeedback')}
            onPress={() => props.ports?.onOpenExternal?.('history')} />
        </> : null}
      </View>
    </View>
  );
}
