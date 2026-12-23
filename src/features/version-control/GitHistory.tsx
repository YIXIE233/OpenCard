import { computed, Scroll, signal, View } from 'nsh';
import { OcButton, OcText } from '../../components/base/index';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { GitController } from './gitController';
import type { CommitSummary, ResetMode } from './gitPorts';
import { label, timeline } from './gitModel';

const laneColors = ['#9172F5', '#2EAF89', '#DE845D', '#4593EB', '#C563A6', '#BC9A33'];
const ink = (lane: number) => laneColors[lane % laneColors.length]!;
const x = (lane: number) => lane * 14 + 6;
const pitch = 44;

function Lanes(props: { row: ReturnType<typeof timeline>[number] }) {
  return <View style={{ width: props.row.width * 14 + 4, height: pitch }}>
    {props.row.pass.map(lane => <View style={{ position: 'absolute', left: x(lane), top: 0,
      width: 2, height: pitch, backgroundColor: ink(lane) }} />)}
    {props.row.incoming ? <View style={{ position: 'absolute', left: x(props.row.lane), top: 0, width: 2,
      height: pitch / 2, backgroundColor: ink(props.row.lane) }} /> : null}
    {props.row.parents.map(parent => <View style={{ position: 'absolute', left: x(Math.min(parent, props.row.lane)),
      width: 2 + Math.abs(parent - props.row.lane) * 14, top: pitch / 2 - 1, height: pitch / 2 + 1,
      borderTopWidth: 2, borderLeftWidth: parent <= props.row.lane ? 2 : 0, borderRightWidth: parent > props.row.lane ? 2 : 0,
      borderColor: ink(parent) }} />)}
    <View style={{ position: 'absolute', left: x(props.row.lane) - 4, top: pitch / 2 - 5,
      width: 10, height: 10, borderRadius: 5, backgroundColor: ink(props.row.lane) }} />
  </View>;
}

function CommitDetail(props: { git: GitController; row: CommitSummary }) {
  const mode = signal<ResetMode>('mixed');
  const revision = () => props.row.id;
  return <Scroll style={{ flex: 1 }}>
    <View style={{ gap: 6 }}>
      <OcText mono size="sm">{revision()}</OcText>
      <OcText tone="muted">
        {props.row.authorName + ' <' + props.row.authorEmail + '> · ' + new Date(props.row.authoredAtSeconds * 1000).toISOString()}
      </OcText>
      <OcText>{props.row.message}</OcText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <OcButton size="sm" label="Cherry-pick"
          onPress={() => props.git.mutate('git_cherry_pick', { revision: revision() }, revision())} />
        <OcButton size="sm" label={t('versionControl.history.revert.action')}
          onPress={() => props.git.mutate('git_revert', { revision: revision() }, revision())} />
        <OcButton size="sm" label="Reset"
          onPress={() => props.git.mutate('git_reset', { revision: revision(), mode: mode() }, mode() + ' ' + revision())} />
        {(['soft', 'mixed', 'hard'] as const).map(item =>
          <OcButton size="sm" label={item} active={mode() === item} onPress={() => mode.set(item)} />)}
      </View>
      {props.row.changedFiles.map(file => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <OcText size="xs" tone={file.status === 'added' ? 'success' : file.status === 'deleted' ? 'danger' : 'accent'}>
          {file.status}
        </OcText>
        <OcButton testID={'git-diff-' + file.path} label={file.path} style={{ flex: 1, justifyContent: 'flex-start' }}
          onPress={() => props.git.diff(props.row, file)} />
        {file.status !== 'deleted' ? <OcButton size="sm" label={t('versionControl.history.restoreFile.confirm')}
          onPress={() => props.git.mutate('git_restore_path', { revision: revision(), path: file.path },
            revision() + ' · ' + file.path)} /> : null}
      </View>)}
    </View>
  </Scroll>;
}

export function GitHistory(props: { git: GitController }) {
  const theme = useOcTheme();
  const rows = computed(() => timeline(props.git.commits()));
  const top = signal(0);
  const height = signal(500);
  const visible = () => {
    const start = Math.max(0, Math.floor(top() / pitch) - 4);
    return rows().slice(start, start + Math.ceil(height() / pitch) + 8).map((row, index) => ({ row, index: start + index }));
  };
  const detail = (row: CommitSummary | null) => row ? <CommitDetail git={props.git} row={row} /> : null;
  return <View style={{ flex: 1, gap: 8 }}>
    {props.git.historyPath() ? <OcButton label={props.git.historyPath() + '  ×'} onPress={() => props.git.history()} /> : null}
    {!rows().length ? <OcText tone="muted">{t('versionControl.timelineNoCommits')}</OcText> : null}
    <Scroll style={{ flex: 1 }} onLayout={e => height.set(e.bounds.size.height)} onScroll={e => top.set(e.offset.y)}>
      <View style={{ height: pitch * rows().length }}>
        {visible().map(({ row, index }) => <View testID={'git-commit-' + row.commit.id} role="button" focusable
          onPress={() => props.git.showCommit(row.commit)} accessibilityLabel={row.commit.summary}
          style={{ position: 'absolute', top: pitch * index, left: 0, right: 0, height: pitch,
            flexDirection: 'row', alignItems: 'center', gap: 6,
            backgroundColor: theme.color(props.git.selected()?.id === row.commit.id ? 'bg-active' : 'bg-surface') }}>
          <Lanes row={row} />
          <View style={{ flex: 1 }}>
            <OcText truncate bold>{row.commit.summary}</OcText>
            <OcText size="sm" tone="muted" truncate>{row.commit.shortId + '  ·  ' + row.commit.authorName}</OcText>
          </View>
        </View>)}
      </View>
    </Scroll>
    {props.git.commits().length >= props.git.limit() && props.git.limit() < 1000 ? <OcButton size="sm"
      label={label('更早的提交', 'Older commits')}
      onPress={() => props.git.history(props.git.historyPath(), props.git.limit() + 50)} /> : null}
    {detail(props.git.selected())}
  </View>;
}
