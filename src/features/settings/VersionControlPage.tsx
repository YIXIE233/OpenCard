import { t } from '../../foundation/i18n';
import { createPublisherKey, defaultCommitterEmail } from './model';
import { PageStack, SectionCard, SwitchRow, TextRow } from './rows';
import type { SettingsPageProps } from './rows';

export function VersionControlPage(props: SettingsPageProps) {
  const regenerate = () => {
    const provided = props.ports?.onRegeneratePublisherKey?.();
    props.patch({
      publisherKey: typeof provided === 'string' && provided ? provided : createPublisherKey(),
    });
  };
  return (
    <PageStack>
      <SectionCard title={t('settings.cards.identity')} testID="settings-vc-identity"
        actions={[{ key: 'identity.regenerate', title: t('settings.actions.regeneratePublisherKey'), icon: 'mdiRefresh' }]}
        onAction={regenerate}>
        <TextRow propertyGrid
          title={t('settings.fields.publisherKey')} description={t('settings.descriptions.publisherKey')}
          rowKey="publisherKey" focusKey={props.focusKey} value={props.value.publisherKey}
          commitOnBlur onChange={publisherKey => props.patch({ publisherKey })}
        />
      </SectionCard>

      <SectionCard title={t('settings.cards.commitIdentity')} icon="mdiSourceBranch" testID="settings-vc-committer">
        <TextRow propertyGrid
          title={t('settings.fields.committerName')} description={t('settings.descriptions.committerName')}
          rowKey="committerName" focusKey={props.focusKey} value={props.value.committerName}
          commitOnBlur placeholder={props.value.publisherKey}
          onChange={s => props.patch({ committerName: s })}
        />
        <TextRow propertyGrid
          title={t('settings.fields.committerEmail')} description={t('settings.descriptions.committerEmail')}
          rowKey="committerEmail" focusKey={props.focusKey} value={props.value.committerEmail}
          commitOnBlur placeholder={defaultCommitterEmail(props.value.committerName.trim() || props.value.publisherKey)}
          onChange={s => props.patch({ committerEmail: s })}
        />
        <SwitchRow propertyGrid
          title={t('settings.fields.createInitialCommit')}
          description={t('settings.descriptions.createInitialCommit')}
          rowKey="createInitialCommit" focusKey={props.focusKey} checked={props.value.createInitialCommit}
          onChange={b => props.patch({ createInitialCommit: b })}
        />
      </SectionCard>
      <SectionCard title={t('settings.cards.projectStructure')} icon="mdiFolderOpenOutline" testID="settings-vc-project"
        actions={[{ key: 'project.adapt', title: t('settings.actions.adaptProject'),
          icon: 'mdiRefresh', disabled: !props.ports?.projectOpen || !props.ports.onAdaptProject }]}
        onAction={() => { if (props.ports?.projectOpen) props.ports.onAdaptProject?.(); }} />
    </PageStack>
  );
}
