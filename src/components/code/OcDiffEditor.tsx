import { cleanup, effect, signal, View } from 'nsh';
import { DiffView } from 'nsh/base';
import type { DiffHunkBounds, DiffStats, DiffViewRef } from 'nsh/base';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { OcMinimapScrollSync } from './codeModel';
import type { OcCodeHunk } from './codeModel';
import { OcCodeMinimap } from './OcCodeMinimap';

export interface OcDiffEditorProps {
  oldValue: string;
  newValue: string;
  language?: string;
  title?: string;
  showMinimap?: boolean;
  testID?: string;
  onStatsChange?: (stats: DiffStats) => void;
}

export function OcDiffEditor(props: OcDiffEditorProps) {
  const theme = useOcTheme();
  const stats = signal<DiffStats | null>(null);
  const hunks = signal<OcCodeHunk[]>([]);
  const bounds = signal<DiffHunkBounds[]>([]);
  const diffRef = signal<DiffViewRef | null>(null);
  const sync = new OcMinimapScrollSync(() => diffRef());
  const scrollTick = signal(0);
  const unsubscribe = sync.subscribe(() => scrollTick.set(scrollTick() + 1));
  let generation = 0;
  cleanup(() => { generation++; unsubscribe(); sync.destroy(); });

  const refreshHunks = async (gen: number, seenOld: string, seenNew: string) => {
    const diff = diffRef();
    if (!diff) return;
    const list = await diff.hunks();
    if (gen !== generation) return;
    if (props.oldValue !== seenOld || props.newValue !== seenNew) return;
    hunks.set(list.map(h => ({
      oldStart: h.oldStart, oldLines: h.oldLines, newStart: h.newStart, newLines: h.newLines,
    })));
  };

  effect(() => {
    const seenOld = props.oldValue;
    const seenNew = props.newValue;
    void refreshHunks(++generation, seenOld, seenNew);
  });

  return (
    <View testID={props.testID ?? 'oc-diff-editor'} style={{ flex: 1, minHeight: 0 }}>
      <View
        style={{
          flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10,
          paddingVertical: 5, backgroundColor: theme.color('bg-raised'),
        }}
      >
        <OcText size="sm">{props.title ?? '并排对比'}</OcText>
        <OcText size="xs" tone="muted">{'只读 · ' + (props.language ?? 'text')}</OcText>
        <View style={{ flex: 1 }} />
        <OcText testID="oc-diff-stats" size="xs" tone="muted">
          {stats() ? ('+' + stats()!.added + ' −' + stats()!.deleted + ' · ' + stats()!.hunks + ' 处变更') : ''}
        </OcText>
      </View>
      <View style={{ flex: 1, flexDirection: 'row', minHeight: 0, backgroundColor: theme.color('bg-raised') }}>
        <DiffView
          testID="oc-diff-view"
          ref={(r) => { diffRef.set(r); }}
          style={{ flex: 1, minWidth: 0 }}
          oldValue={props.oldValue}
          newValue={props.newValue}
          language={props.language ?? 'text'}
          layout="split"
          inline="word"
          indicators="classic"
          contextLines={3}
          expandAll
          lineNumbers
          highlighting
          fontFamily="Consolas"
          fontSize={13}
          lineHeight={20}
          onScroll={(e) => sync.onScroll({
            x: e.offset.x, y: e.offset.y,
            viewHeight: e.size.height, totalHeight: e.contentSize.height,
          })}
          onStatsChange={(e) => {
            stats.set(e.stats);
            props.onStatsChange?.(e.stats);
            void refreshHunks(++generation, props.oldValue, props.newValue);
          }}
          onHunkBoundsChange={(e) => bounds.set(e.hunkBounds)}
          styles={{
            gutter: { backgroundColor: theme.color('bg-raised') },
            lineNumber: { color: theme.color('fg-subtle') },
            content: { paddingTop: 8, paddingBottom: 8, backgroundColor: theme.color('bg-raised') },
            line: { color: theme.color('fg-default') },
            lineAdded: { backgroundColor: '#23bd7628' },
            lineDeleted: { backgroundColor: '#f45e7728' },
            wordAdded: { backgroundColor: '#23bd7655' },
            wordDeleted: { backgroundColor: '#f45e7755' },
          }}
        />
        {(props.showMinimap ?? true) && (
          <OcCodeMinimap
            testID="oc-diff-minimap"
            text={() => props.newValue}
            language={() => props.language ?? 'text'}
            dark={() => theme.id() === 'dark'}
            hunks={() => hunks()}
            hunkBounds={() => bounds()}
            sync={sync}
          />
        )}
      </View>
      <View
        style={{
          flexDirection: 'row', alignItems: 'center', gap: 12, height: 28,
          paddingHorizontal: 10, backgroundColor: theme.color('bg-raised'),
        }}
      >
        <OcText testID="oc-diff-scroll" size="xs" tone="muted">
          {scrollTick() >= 0 ? ('视口 ' + Math.round(sync.state.y) + ' / ' +
            Math.max(0, Math.round(sync.state.totalHeight - sync.state.viewHeight)))
          : ''}
        </OcText>
        <OcText testID="oc-diff-hunks" size="xs" tone="muted">
          {'变更块 ' + hunks().length}
        </OcText>
        <View style={{ flex: 1 }} />
        <OcText size="xs" tone="muted">{'Consolas 13/20 · split'}</OcText>
      </View>
    </View>
  );
}
