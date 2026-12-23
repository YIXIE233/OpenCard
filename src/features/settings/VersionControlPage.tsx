import { View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { createPublisherKey } from './model';
import { PageStack, SectionCard, SettingRow, SwitchRow, TextRow } from './rows';
import type { SettingsPageProps } from './rows';

export function VersionControlPage(props: SettingsPageProps) {
  const theme = useOcTheme();
  const regenerate = () => {
    const provided = props.ports?.onRegeneratePublisherKey?.();
    props.patch({
      publisherKey: typeof provided === 'string' && provided ? provided : createPublisherKey(),
    });
  };
  return (
    <PageStack>
      <SectionCard title={t('settings.cards.identity')} icon="mdiAccountGroupOutline" testID="settings-vc-identity">
        <SettingRow
          title={t('settings.fields.publisherKey')} description={t('settings.descriptions.publisherKey')}
          rowKey="publisherKey" focusKey={props.focusKey}
        >
          <OcText mono>{props.value.publisherKey}</OcText>
        </SettingRow>
        <View style={{ paddingTop: theme.number('space-sm') }}>
          <OcButton size="sm" variant="outline" icon="mdiRefresh" label={t('settings.actions.regeneratePublisherKey')}
            onPress={regenerate} />
        </View>
      </SectionCard>

      <SectionCard title={t('settings.cards.commitIdentity')} icon="mdiSourceBranch" testID="settings-vc-committer">
        <TextRow
          title={t('settings.fields.committerName')} description={t('settings.descriptions.committerName')}
          rowKey="committerName" focusKey={props.focusKey} value={props.value.committerName}
          onChange={s => props.patch({ committerName: s })}
        />
        <TextRow
          title={t('settings.fields.committerEmail')} description={t('settings.descriptions.committerEmail')}
          rowKey="committerEmail" focusKey={props.focusKey} value={props.value.committerEmail}
          placeholder={props.value.committerName ? '' : 'name@noreply.example'}
          onChange={s => props.patch({ committerEmail: s })}
        />
        <SwitchRow
          title={t('settings.fields.createInitialCommit')}
          description={t('settings.descriptions.createInitialCommit')}
          rowKey="createInitialCommit" focusKey={props.focusKey} checked={props.value.createInitialCommit}
          onChange={b => props.patch({ createInitialCommit: b })}
        />
      </SectionCard>
    </PageStack>
  );
}
