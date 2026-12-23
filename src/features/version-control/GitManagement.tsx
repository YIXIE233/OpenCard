import { signal, View } from 'nsh';
import { OcButton, OcCheckbox, OcFieldInput, OcText } from '../../components/base/index';
import { OcDialog } from '../../components/standard/OcDialog';
import { t } from '../../foundation/i18n';
import type { GitController, Panel } from './gitController';
import type { PullStrategy } from './gitPorts';
import { label } from './gitModel';

export function panelNames(): Record<Panel, string> {
  return {
    branches: label('分支', 'Branches'), tags: label('标签', 'Tags'), stashes: label('贮藏', 'Stashes'),
    remotes: label('远端', 'Remotes'), identity: label('提交身份', 'Identity'),
  };
}

export function IdentityForm(props: { git: GitController; init?: boolean }) {
  const name = signal(props.git.identity().name);
  const email = signal(props.git.identity().email);
  const url = signal('');
  const branch = signal('');
  const identity = () => ({ name: name().trim(), email: email().trim() });
  const disabled = () => props.git.busy() || !identity().name || !identity().email;
  const submit = () => props.init ? props.git.mutate('git_initialize', identity()) : props.git.saveIdentity(identity());
  const clone = () => props.git.mutate('git_clone', { url: url().trim(), branch: branch().trim() || undefined, identity: identity() });
  return <View style={{ gap: 8 }}>
    <OcText bold>{panelNames().identity}</OcText>
    <OcFieldInput testID="git-name" placeholder="user.name" value={name()} onChange={name.set} />
    <OcFieldInput testID="git-email" placeholder="user.email" value={email()} onChange={email.set} />
    <OcButton testID="git-save-identity" variant="solid" disabled={disabled()} onPress={submit}
      label={props.init ? t('versionControl.initializeRepository') : label('保存', 'Save')} />
    {props.init ? <View style={{ gap: 8, marginTop: 12 }}>
      <OcText bold>{label('或克隆到当前目录', 'Or clone into this directory')}</OcText>
      <OcFieldInput placeholder="URL" value={url()} onChange={url.set} />
      <OcFieldInput placeholder={label('分支（可选）', 'Branch (optional)')} value={branch()} onChange={branch.set} />
      <OcButton label="Clone" disabled={disabled() || !url().trim()} variant="outline" onPress={clone} />
    </View> : null}
  </View>;
}

function References(props: { git: GitController; tags: boolean }) {
  const name = signal('');
  const revision = signal('');
  const message = signal('');
  const create = () => {
    const target = revision().trim() || undefined;
    const options = { name: name().trim(), force: false };
    return props.tags ? props.git.mutate('git_create_tag', { ...options, target, message: message() })
      : props.git.mutate('git_create_branch', { ...options, start: target });
  };
  return <View style={{ gap: 8 }}>
    <OcFieldInput placeholder={label('新名称', 'New name')} value={name()} onChange={name.set} />
    <OcFieldInput placeholder="HEAD" value={revision()} onChange={revision.set} />
    {props.tags ? <OcFieldInput placeholder={label('标签说明', 'Tag message')} value={message()} onChange={message.set} /> : null}
    <OcButton label={label('创建', 'Create')} disabled={!name().trim() || props.git.busy()} onPress={create} variant="solid" />
    {props.tags ? props.git.tags().map(tag => <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <OcText style={{ flex: 1 }}>{tag.name + '  ' + tag.target.slice(0, 8)}</OcText>
      <OcButton label={label('删除', 'Delete')} onPress={() => props.git.mutate('git_delete_tag', { name: tag.name }, tag.name)} />
    </View>) : props.git.branches().map(item => <View style={{ gap: 4 }}>
      <OcText bold={item.current} tone={item.current ? 'accent' : 'default'}>
        {(item.current ? '●  ' : '') + item.name + '  ' + (item.target?.slice(0, 8) ?? '')}
      </OcText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <OcButton label="Merge" disabled={item.current}
          onPress={() => props.git.mutate('git_merge', { revision: item.name, fastForwardOnly: false }, item.name)} />
        <OcButton label="Rebase" disabled={item.current}
          onPress={() => props.git.mutate('git_rebase_start', { upstream: item.name }, item.name)} />
        {item.local ? <OcButton label={label('改名', 'Rename')} disabled={!name().trim()}
          onPress={() => props.git.mutate('git_rename_branch', { name: item.name, newName: name().trim(), force: false })} /> : null}
        {item.local ? <OcButton label={label('删除', 'Delete')} disabled={item.current}
          onPress={() => props.git.mutate('git_delete_branch', { name: item.name }, item.name)} /> : null}
      </View>
    </View>)}
  </View>;
}

function Stashes(props: { git: GitController }) {
  const message = signal('');
  const untracked = signal(false);
  const ignored = signal(false);
  const create = () => props.git.mutate('git_create_stash', {
    message: message(), includeUntracked: untracked(), includeIgnored: ignored(),
  });
  return <View style={{ gap: 8 }}>
    <OcFieldInput placeholder={label('贮藏说明', 'Stash message')} value={message()} onChange={message.set} />
    <OcCheckbox label={label('包括未跟踪项', 'Include untracked')} checked={untracked()} onChange={untracked.set} />
    <OcCheckbox label={label('包括忽略项', 'Include ignored')} checked={ignored()} onChange={ignored.set} />
    <OcButton label="Stash" variant="solid" disabled={props.git.busy()} onPress={create} />
    {props.git.stashes().map(item => <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <OcText style={{ flex: 1 }}>{item.index + '  ' + item.message}</OcText>
      <OcButton label="Apply" onPress={() => props.git.mutate('git_apply_stash', { index: item.index })} />
      <OcButton label="Drop" onPress={() => props.git.mutate('git_drop_stash', { index: item.index }, item.message)} />
    </View>)}
  </View>;
}

function Remotes(props: { git: GitController }) {
  const name = signal('');
  const url = signal('');
  const branch = signal(props.git.repository()?.currentBranch ?? '');
  const strategy = signal<PullStrategy>('fast-forward-only');
  const push = (remote: string) => {
    const ref = 'refs/heads/' + branch().trim();
    return props.git.mutate('git_push', { remote, refspecs: [ref + ':' + ref] }, remote + '/' + branch().trim());
  };
  const pull = (remote: string) => props.git.mutate('git_pull', { remote, branch: branch().trim(), strategy: strategy() }, remote);
  return <View style={{ gap: 8 }}>
    <OcFieldInput placeholder={label('新名称', 'New name')} value={name()} onChange={name.set} />
    <OcFieldInput placeholder="URL" value={url()} onChange={url.set} />
    <OcButton variant="solid" label={label('添加远端', 'Add remote')} disabled={!name().trim() || !url().trim()}
      onPress={() => props.git.mutate('git_add_remote', { name: name().trim(), url: url().trim() })} />
    <OcFieldInput placeholder={panelNames().branches} value={branch()} onChange={branch.set} />
    <View style={{ flexDirection: 'row' }}>
      {(['fast-forward-only', 'merge', 'rebase'] as const).map(item =>
        <OcButton size="sm" label={item} active={strategy() === item} onPress={() => strategy.set(item)} />)}
    </View>
    {props.git.remotes().map(item => <View style={{ gap: 4 }}>
      <OcText bold>{item.name}</OcText>
      <OcText tone="muted" truncate>{item.url?.replace(/:\/\/[^/]*@/, '://') ?? ''}</OcText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <OcButton label="Fetch" onPress={() => props.git.mutate('git_fetch', { remote: item.name, refspecs: [] })} />
        <OcButton label="Pull" disabled={!branch().trim()} onPress={() => pull(item.name)} />
        <OcButton label="Push" disabled={!branch().trim()} onPress={() => push(item.name)} />
        <OcButton label={label('改名', 'Rename')} disabled={!name().trim()}
          onPress={() => props.git.mutate('git_rename_remote', { name: item.name, newName: name().trim(), force: false })} />
        <OcButton label={label('删除', 'Delete')} onPress={() => props.git.mutate('git_delete_remote', { name: item.name }, item.name)} />
      </View>
    </View>)}
  </View>;
}

export function GitManagement(props: { git: GitController }) {
  const close = () => props.git.panel.set(null);
  return <OcDialog open={!!props.git.panel()} title={panelNames()[props.git.panel() ?? 'identity']} onRequestClose={close}
    scrollable dismissible={!props.git.busy()} footer={<OcButton label={label('关闭', 'Close')} onPress={close} />}>
    {props.git.error() ? <OcText tone="danger">{props.git.error()}</OcText> : null}
    {props.git.notice() ? <OcText tone="success">{props.git.notice()}</OcText> : null}
    {props.git.panel() === 'identity' ? <IdentityForm git={props.git} /> : null}
    {props.git.panel() === 'branches' ? <References git={props.git} tags={false} /> : null}
    {props.git.panel() === 'tags' ? <References git={props.git} tags /> : null}
    {props.git.panel() === 'stashes' ? <Stashes git={props.git} /> : null}
    {props.git.panel() === 'remotes' ? <Remotes git={props.git} /> : null}
  </OcDialog>;
}
