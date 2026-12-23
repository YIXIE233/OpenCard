import { Image, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcEntryMotion } from '../../theme/OcMotion';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import logo from '../../../assets/opencard-logo.png';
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

export function ReleaseNotes(props: { source?: string }) {
  const sections = () => parseReleaseNotes(props.source || EMBEDDED_RELEASE_NOTES);
  return <View style={{ gap: 4 }}>
    {sections().map(section => <View style={{ gap: 2 }}>
      {!!section.heading && <OcText bold>{section.heading}</OcText>}
      {section.items.map(item => <View style={{ flexDirection: 'row', gap: 6 }}>
        <OcText tone="muted">•</OcText>
        <OcText tone="muted" style={{ flex: 1, lineHeight: 20 }}>
          {item.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map(s => s.startsWith('**')
            ? <OcText bold>{s.slice(2, -2)}</OcText> : s.startsWith('`') ? <OcText mono>{s.slice(1, -1)}</OcText> : s)}
        </OcText>
      </View>)}
    </View>)}
  </View>;
}

export function AboutPage(props: SettingsPageProps & { back?: () => void }) {
  const theme = useOcTheme();
  const entry = useOcEntryMotion('about-content-enter');
  return <View testID="settings-about" style={[{ gap: 14, minWidth: 0 }, entry.style()]}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingBottom: 16,
      borderBottomWidth: 1, borderBottomColor: theme.staticColor('border-muted') }}>
      <Image src={logo.url} accessibilityLabel="OpenCard" style={{ width: 72, height: 72 }} />
      <View style={{ flex: 1, gap: 4 }}>
        <OcText bold style={{ fontSize: 30, lineHeight: 36 }}>OpenCard</OcText>
        <OcText tone="subtle">{t('app.about.version', { version: OPEN_CARD_VERSION })}</OcText>
      </View>
      {!!props.ports?.updateAvailableVersion && props.ports.onDownloadUpdate && <OcButton variant="ghost" size="sm" iconOnly
        icon="mdiDownload" accessibilityLabel={t('app.updater.available', { version: props.ports.updateAvailableVersion })}
        disabled={props.ports.downloadingUpdate || props.ports.installingUpdate || props.ports.updateDownloaded}
        onPress={props.ports.onDownloadUpdate} />}
    </View>
    <OcText tone="muted">{t('app.about.description')}</OcText>
    <OcText tone="muted">{t('app.about.detail')}</OcText>
    <OcText bold size="lg">{t('app.about.releaseNotes')}</OcText>
    <ReleaseNotes source={props.ports?.releaseNotes} />
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <OcText size="sm" tone="muted" style={{ flex: 1 }}>{t('app.about.copyright')}</OcText>
      <OcButton variant="outline" icon="mdiPencilOutline" label={t('app.menu.sendFeedback')}
        onPress={() => props.ports?.onOpenExternal?.('feedback')} />
      <OcButton variant="outline" icon="mdiFormatListBulletedSquare" label={t('app.menu.viewFeedback')}
        onPress={() => props.ports?.onOpenExternal?.('history')} />
      {props.back && <OcButton variant="outline" icon="mdiArrowLeft" label={t('app.shell.back')} onPress={props.back} />}
    </View>
  </View>;
}
