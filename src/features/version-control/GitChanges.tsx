import { signal, View } from 'nsh';
import { OcButton, OcCheckbox, OcFieldInput, OcText } from '../../components/base/index';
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
  </View>;
}

export function GitChanges(props: { git: GitController }) {
  const hidden = signal<string[]>([]);
  const key = signal('');
  const selected = () => props.git.tree().leaves.get(key());
  const selectedFile = () => selected() && !selected()!.path.endsWith('/');
  const paths = () => {
    const change = selected();
    if (change) return [change.path];
    return [...props.git.tree().leaves].filter(([k]) => k.startsWith(key() + '/')).map(([, row]) => row.path);
  };
  const staged = () => key().split('/')[0] === 'staged';
  const mode = () => staged() ? 'git_unstage' : 'git_stage';
  const toggle = (folder: string, open: boolean) =>
    hidden.set(open ? hidden().filter(item => item !== folder) : [...hidden(), folder]);
  const open = (id: string) => {
    const item = props.git.tree().leaves.get(id);
    if (item && !item.path.endsWith('/')) void props.git.openChange(item);
  };
  const hasSelection = () => props.git.tree().data.items.has(key());
  return <View style={{ flex: 1, gap: 8 }}>
    {props.git.operation() !== 'clean' || props.git.blocked() ? <OperationBanner git={props.git} /> : null}
    <View style={{ flex: 1, minHeight: 0 }}>
      <OcTree data={props.git.tree().data} fill virtualized placeholder={t('versionControl.changesEmpty')}
        expandedKeys={props.git.tree().folders.filter(folder => !hidden().includes(folder))}
        selectedKeys={hasSelection() ? [key()] : []} onSelectionChange={event => key.set(event.triggerKey)}
        onExpansionChange={event => toggle(event.key, event.expanded)} activationMode="double-click"
        onNodeActivate={event => open(event.key)} />
    </View>
    {hasSelection() ? <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap' }}>
      <OcButton size="sm" testID="git-toggle-stage" label={staged() ? label('取消暂存', 'Unstage') : label('暂存', 'Stage')}
        disabled={props.git.busy()} onPress={() => props.git.mutate(mode(), { paths: paths() })} />
      <OcButton size="sm" label={t('versionControl.changesDiscard')} disabled={props.git.busy()}
        onPress={() => props.git.mutate('git_discard', { paths: paths() }, paths().join('\n'))} />
      {selectedFile() ? <OcButton size="sm" label={label('打开', 'Open')} onPress={() => open(key())} /> : null}
      {selectedFile() ? <OcButton size="sm" label={t('versionControl.timeline')}
        onPress={() => props.git.history(selected()!.path)} /> : null}
    </View> : null}
  </View>;
}

export function CommitDialog(props: { git: GitController; open: boolean; close(): void }) {
  const submit = async () => {
    await props.git.commit();
    if (props.git.notice() && !props.git.error()) props.close();
  };
  return <OcDialog open={props.open} title={t('editorUi.checkpoint')} onRequestClose={props.close} dismissible={!props.git.busy()}>
    {props.git.error() ? <OcText tone="danger">{props.git.error()}</OcText> : null}
    <View style={{ flexDirection: 'row', gap: 4 }}>
      <OcButton testID="git-stage-all" size="sm" label={label('全部暂存', 'Stage all')}
        disabled={props.git.busy() || props.git.blocked() ||
          !(props.git.tree().groups.unstaged.length + props.git.tree().groups.untracked.length)}
        onPress={() => props.git.mutate('git_stage_all', undefined)} />
      <OcButton testID="git-unstage-all" size="sm" label={label('全部取消暂存', 'Unstage all')}
        disabled={props.git.busy() || !props.git.tree().groups.staged.length}
        onPress={() => props.git.mutate('git_unstage_all', undefined)} />
    </View>
    <OcFieldInput as="textarea" testID="git-message" style={{ height: 72 }} value={props.git.message()}
      disabled={props.git.busy() || props.git.rebasing()} onChange={props.git.message.set}
      placeholder={t('versionControl.commitDialog.summaryPlaceholder')} />
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <OcCheckbox label={label('修订上次提交', 'Amend')} checked={props.git.amend()} testID="git-amend"
        disabled={props.git.busy() || !props.git.repository()?.head || props.git.operation() !== 'clean'} onChange={props.git.amend.set} />
      <OcButton testID="git-commit" variant="solid" disabled={!props.git.canCommit()} onPress={submit}
        label={t('versionControl.commitDialog.commit') + '  ' + props.git.tree().groups.staged.length} />
    </View>
  </OcDialog>;
}
