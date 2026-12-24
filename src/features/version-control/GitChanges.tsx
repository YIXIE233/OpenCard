import { View } from 'nsh';
import { OcButton, OcFieldInput, OcText } from '../../components/base/index';
import { OcTree } from '../../components/standard/OcTree';
import { OcDialog } from '../../components/standard/OcDialog';
import { t } from '../../foundation/i18n';
import type { GitController } from './gitController';
import { label } from './gitModel';

function OperationBanner(props: { git: GitController }) {
  const continuing = () => props.git.rebasing() ? props.git.mutate('git_rebase_continue', undefined) : props.git.commit();
  return <View style={{ gap: 4 }}>
    <OcText testID="git-operation" tone="warning" bold>
      {props.git.operation() + (props.git.blocked() ? label(' · 先解决冲突并暂存', ' · Resolve and stage conflicts') : '')}
    </OcText>
    <View style={{ flexDirection: 'row', gap: 4 }}>
      <OcButton testID="git-continue" size="sm" variant="soft" label={label('继续', 'Continue')}
        disabled={props.git.rebasing() ? props.git.busy() || props.git.blocked() : !props.git.canCommit()} onPress={continuing} />
      <OcButton size="sm" testID="git-abort" label={label('中止', 'Abort')} disabled={props.git.busy()}
        onPress={() => props.git.mutate('git_abort_operation', undefined, props.git.operation())} />
      <OcButton size="sm" label={label('清理状态', 'Clean up state')} disabled={props.git.busy() || props.git.blocked()}
        onPress={() => props.git.mutate('git_cleanup_state', undefined, props.git.operation())} />
    </View>
    {props.git.status()?.entries.filter(entry => entry.conflicted).map(entry =>
      <OcButton size="sm" testID="git-toggle-stage" disabled={props.git.busy()}
        label={label('暂存', 'Stage') + ' ' + entry.path}
        onPress={() => props.git.mutate('git_stage', { paths: [entry.path] })} />)}
  </View>;
}

export function GitChanges(props: { git: GitController }) {
  const { git } = props;
  return <View style={{ flex: 1, minHeight: 0 }}>
    {git.operation() !== 'clean' || git.blocked() ? <OperationBanner git={git} /> : null}
    <OcTree data={git.changes()} fill virtualized placeholder={t('versionControl.changesEmpty')}
      expandedKeys={git.expanded()} onExpansionChange={event => git.expand(event.key, event.expanded)}
      selectionMode="none" activationMode="single-click" actionVisibility="always"
      onNodeActivate={event => void git.openChange(event.key)} onAction={event => git.changeAction(event.key, event.actionKey)} />
  </View>;
}

export function CommitDialog(props: { git: GitController; open: boolean; close(): void }) {
  const { git } = props;
  const cancel = () => {
    if (git.busy()) return;
    git.message.set('');
    git.description.set('');
    props.close();
  };
  const submit = async () => {
    if (await git.commit()) props.close();
  };
  return <OcDialog open={props.open} title={t('versionControl.commitDialog.title')} onRequestClose={cancel} dismissible={!git.busy()}
    footer={<View style={{ flexDirection: 'row', gap: 8 }}>
      <OcButton label={t('versionControl.commitDialog.cancel')} disabled={git.busy()} onPress={cancel} />
      <OcButton testID="git-commit" variant="solid" disabled={!git.canCommit()} onPress={submit}
        label={t(git.busy() ? 'versionControl.commitDialog.committing' : 'versionControl.commitDialog.commit')} />
    </View>}>
    <OcText>{t('versionControl.commitDialog.description')}</OcText>
    <OcText>{t('versionControl.commitDialog.summaryLabel')}</OcText>
    <OcFieldInput testID="git-message" value={git.message()} disabled={git.busy()} onChange={git.message.set}
      placeholder={t('versionControl.commitDialog.summaryPlaceholder')} />
    <OcText>{t('versionControl.commitDialog.descriptionLabel')}</OcText>
    <OcFieldInput as="textarea" testID="git-description" style={{ height: 72 }} value={git.description()}
      disabled={git.busy()} onChange={git.description.set} placeholder={t('versionControl.commitDialog.descriptionPlaceholder')} />
    {git.error() ? <OcText tone="danger">{git.error()}</OcText> : null}
  </OcDialog>;
}
