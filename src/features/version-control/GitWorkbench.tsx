import { cleanup, signal, View } from 'nsh';
import { OcButton, OcText } from '../../components/base/index';
import { t } from '../../foundation/i18n';
import { CommitDialog, GitChanges } from './GitChanges';
import { GitHistory } from './GitHistory';
import { GitManagement, IdentityForm, panelNames } from './GitManagement';
import { createGitWorkbench } from './gitController';
import type { Panel } from './gitController';
import type { GitWorkbenchPorts } from './gitPorts';

export interface GitWorkbenchProps { ports: GitWorkbenchPorts; testID?: string }

export function GitWorkbench(props: GitWorkbenchProps) {
  const git = createGitWorkbench(props.ports);
  cleanup(git.start());
  const panels = Object.keys(panelNames()) as Panel[];
  const changes = signal(true);
  const history = signal(true);
  const commit = signal(false);
  const more = signal(false);
  return <View testID={props.testID} style={{ flex: 1, minWidth: 0, padding: 8, gap: 4 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {git.repository()?.initialized && <OcButton testID="git-checkpoint" size="sm" variant="ghost" label={t('editorUi.checkpoint')}
        icon="mdiSourceCommit" disabled={git.busy()} onPress={() => commit.set(true)} />}
      <View style={{ flex: 1 }} />
      <OcButton size="sm" icon="mdiRefresh" iconOnly disabled={git.busy()} label={t('versionControl.timelineRefresh')}
        testID="git-refresh" onPress={git.refresh} />
      <OcButton size="sm" testID="git-more" label="⋯" onPress={() => more.set(!more())} />
    </View>
    {git.error() ? <OcText tone="danger" testID="git-error">{git.error()}</OcText> : null}
    {git.notice() ? <OcText tone="success" testID="git-result">{git.notice()}</OcText> : null}
    {git.repository()?.initialized ? <View style={{ flex: 1, gap: 4 }}>
      <OcButton testID="git-ignore" size="sm" variant="ghost" label={t('editorUi.editIgnore')} icon="mdiEyeOffOutline"
        style={{ alignSelf: 'flex-start' }} disabled={!props.ports.editIgnore} onPress={() => props.ports.editIgnore?.()} />
      {more() && <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {panels.map(key => <OcButton testID={'git-' + key} label={panelNames()[key]} size="sm"
          disabled={git.busy()} onPress={() => git.openPanel(key)} />)}
      </View>}
      <OcButton testID="git-changes" size="sm" variant="ghost" style={{ justifyContent: 'flex-start' }}
        label={t('versionControl.changes') + (changes() ? '  ⌄' : '  ›')} onPress={() => changes.set(!changes())} />
      {changes() && <GitChanges git={git} />}
      <OcButton testID="git-history" size="sm" variant="ghost" style={{ justifyContent: 'flex-start' }}
        label={t('versionControl.versionGraph') + (history() ? '  ⌄' : '  ›')} onPress={() => history.set(!history())} />
      {history() && <GitHistory git={git} />}
      <CommitDialog git={git} open={commit()} close={() => commit.set(false)} />
      <GitManagement git={git} />
    </View> : git.status() ? <IdentityForm git={git} init /> : null}
  </View>;
}
