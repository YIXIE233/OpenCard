import { cleanup, computed, effect, signal, View } from 'nsh';
import { DiffView, Input } from 'nsh/base';
import { editorSearch } from './editorSearch';
import { t } from '../../foundation/i18n';
import { OcButton } from '../base/OcButton';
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
  revealLine?: number;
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
  const wide = signal(true);
  const find = editorSearch(() => diffRef()?.selectedText(), () => diffRef()?.node.focus(), () => false);
  const active = signal(0);
  const results = computed(() => {
    const query = find.open() && find.query().toLowerCase();
    const lines: { side: 'new' | 'old'; start: number; end: number }[] = [];
    if (query) for (const side of ['new', 'old'] as const) {
      (side === 'new' ? props.newValue : props.oldValue).split('\n').forEach((line, i) => {
        if (line.toLowerCase().includes(query)) lines.push({ side, start: i, end: i });
      });
    }
    return lines;
  });
  const step = (n: number) => active.set((active() + n + results().length) % Math.max(1, results().length));
  effect(() => {
    const index = props.revealLine;
    if (index != null) diffRef()?.revealLine('new', Math.max(0, Math.floor(index) - 1));
  });
  effect(() => {
    const hit = results()[active()];
    if (find.open()) diffRef()?.setSelectedLines(hit ?? null);
    if (hit) diffRef()?.revealLine(hit.side, hit.start);
  });
  let generation = 0;
  cleanup(() => { generation++; sync.destroy(); });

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
    <View testID={props.testID ?? 'oc-diff-editor'} style={{ flex: 1, minHeight: 0 }}
      onFocusIn={find.focus} onFocusOut={find.blur} onLayout={e => wide.set(e.bounds.size.width >= 640)}>
      {find.open() && <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 6 }}>
        <Input testID="oc-diff-needle" autoFocus placeholder={t('editorUi.code.find')} value={find.query()}
          style={{ flex: 1 }} onChange={e => { active.set(0); find.query.set(e.value); }} onSubmit={() => step(1)} />
        <OcText>{(results().length ? active() + 1 : 0) + '/' + results().length}</OcText>
        <OcButton size="sm" label={t('editorUi.code.previous')} onPress={() => step(-1)} />
        <OcButton size="sm" label={t('editorUi.code.next')} onPress={() => step(1)} />
        <OcButton size="sm" icon="mdiClose" iconOnly label={t('editorUi.pdf.closeSearch')} onPress={find.close} />
      </View>}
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
          focusable fontFamily={theme.token('font-mono')}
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
        {wide() && (props.showMinimap ?? true) && (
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
    </View>
  );
}
