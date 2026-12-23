import { cleanup, View } from 'nsh';
import { OcButton, OcText } from '../../components/base/index';
import { t } from '../../foundation/i18n';
import { GitChanges } from './GitChanges';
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
  return <View testID={props.testID} style={{ flex: 1, minWidth: 0, padding: 12, gap: 8 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <OcText style={{ flex: 1 }} bold truncate>
        {git.repository()?.currentBranch ?? git.repository()?.head?.slice(0, 9) ?? t('versionControl.title')}
      </OcText>
      <OcButton size="sm" disabled={git.busy()} label={git.busy() ? '…' : t('versionControl.timelineRefresh')}
        testID="git-refresh" onPress={git.refresh} />
    </View>
    {git.error() ? <OcText tone="danger" testID="git-error">{git.error()}</OcText> : null}
    {git.notice() ? <OcText tone="success" testID="git-result">{git.notice()}</OcText> : null}
    {git.repository()?.initialized ? <View style={{ flex: 1, gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <OcButton testID="git-changes" label={t('versionControl.changes')} active={git.view() === 'changes'}
          disabled={git.busy()} onPress={() => git.view.set('changes')} />
        <OcButton testID="git-history" label={t('versionControl.versionGraph')} active={git.view() === 'history'}
          disabled={git.busy()} onPress={() => git.history()} />
        {panels.map(key => <OcButton testID={'git-' + key} label={panelNames()[key]} size="sm"
          disabled={git.busy()} onPress={() => git.openPanel(key)} />)}
      </View>
      {git.view() === 'changes' ? <GitChanges git={git} /> : <GitHistory git={git} />}
      <GitManagement git={git} />
    </View> : git.status() ? <IdentityForm git={git} init /> : null}
  </View>;
}
