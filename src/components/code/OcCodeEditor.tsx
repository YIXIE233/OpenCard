import { cleanup, effect, signal, View } from 'nsh';
import { Editor, Input } from 'nsh/base';
import type { EditorFoldRange, EditorRef } from 'nsh/base';
import { useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import { OcMinimapScrollSync } from './codeModel';
import { editorSearch } from './editorSearch';
import { OcCodeMinimap } from './OcCodeMinimap';

export interface OcCodeEditorProps {
  value?: string;
  defaultValue?: string;
  language?: string;
  filename?: string;
  readOnly?: boolean;
  autoFocus?: boolean;
  showMinimap?: boolean;
  testID?: string;
  onChange?: (value: string) => void;
  onCursorChange?: (line: number, column: number) => void;
  revealLine?: number;
}

export function OcCodeEditor(props: OcCodeEditorProps) {
  const theme = useOcTheme();
  const ink = () => theme.id() === 'dark' ? theme.staticColor('fg-default') : '#383A42';
  const controlled = () => props.value !== undefined;
  const internal = signal(props.defaultValue ?? '');
  const text = () => controlled() ? props.value ?? '' : internal();
  const wide = signal(true);
  const folds = signal<EditorFoldRange[]>([]);
  const replacement = signal('');
  const matchInfo = signal({ count: 0, current: null as number | null });
  const replaced = signal<number | null>(null);
  const editorRef = signal<EditorRef | null>(null);

  const sync = new OcMinimapScrollSync(() => editorRef());
  const find = editorSearch(() => editorRef()?.selectedText(), () => editorRef()?.focus(), () => !props.readOnly);
  const { query, open: findOpen } = find;
  cleanup(() => sync.destroy());
  const language = () => props.language ?? props.filename?.split('.').pop() ?? 'text';
  effect(() => {
    const line = props.revealLine;
    const editor = editorRef();
    if (line != null && editor) editor.scrollToLine(Math.max(0, Math.floor(line) - 1));
  });

  const applyChange = (value: string) => {
    if (!controlled()) internal.set(value);
    props.onChange?.(value);
  };
  const replaceAll = async () => {
    const ed = editorRef();
    if (!ed || props.readOnly || !query()) return;
    const result = await ed.replaceAll(replacement());
    replaced.set(result.count);
  };

  return (
    <View testID={props.testID ?? 'oc-code-editor'} style={{ flex: 1, minHeight: 0 }}
      onFocusIn={find.focus} onFocusOut={find.blur} onLayout={e => wide.set(e.bounds.size.width >= 460)}>
      {findOpen() && (
        <View style={{ backgroundColor: theme.color('bg-raised'), gap: 4, paddingHorizontal: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Input testID="oc-code-needle" value={query()} autoFocus style={{ flex: 1, minWidth: 0 }}
              onFocus={find.focus} onBlur={find.blur} onKeyPress={e => { if (e.key === 'Escape') find.close(); }}
              placeholder={t('editorUi.code.find')}
              onChange={(e) => query.set(e.value)}
              onSubmit={() => editorRef()?.run('findNext')} />
            <OcText testID="oc-code-match-count" size="xs" tone="muted">
              {matchInfo().current != null
                ? String((matchInfo().current ?? 0) + 1) + '/' + String(matchInfo().count)
                : String(matchInfo().count)}
            </OcText>
            <OcButton testID="oc-code-find-prev" size="sm" label={t('editorUi.code.previous')}
              onPress={() => editorRef()?.run('findPrevious')} />
            <OcButton testID="oc-code-find-next" size="sm" label={t('editorUi.code.next')}
              onPress={() => editorRef()?.run('findNext')} />
            <OcButton size="sm" icon="mdiClose" iconOnly label={t('editorUi.pdf.closeSearch')} onPress={find.close} />
          </View>
          {find.replacing() && !props.readOnly && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Input testID="oc-code-replacement" value={replacement()} placeholder={t('editorUi.code.replaceWith')}
              onFocus={find.focus} onBlur={find.blur} onKeyPress={e => { if (e.key === 'Escape') find.close(); }}
              style={{ flex: 1, minWidth: 0 }}
              onChange={(e) => replacement.set(e.value)} />
            <OcButton testID="oc-code-replace" size="sm" label={t('editorUi.code.replace')} disabled={props.readOnly || !query()}
              onPress={() => editorRef()?.replace(replacement())} />
            <OcButton testID="oc-code-replace-all" size="sm" label={t('editorUi.code.replaceAll')} disabled={props.readOnly || !query()}
              onPress={() => { void replaceAll(); }} />
            {replaced() != null && <OcText size="xs" tone="muted">{t('editorUi.code.replaced', { count: replaced() ?? 0 })}</OcText>}
          </View>}
        </View>
      )}
      <View style={{ flex: 1, flexDirection: 'row', minHeight: 0, backgroundColor: theme.color('bg-raised') }}>
        <Editor
          testID="oc-code-editor-surface"
          ref={(r) => { editorRef.set(r); }}
          style={{ flex: 1, minWidth: 0, backgroundColor: theme.color('bg-raised') }}
          value={text()}
          language={language()}
          readOnly={props.readOnly}
          autoFocus={props.autoFocus}
          onFocus={find.focus}
          onBlur={find.blur}
          fontFamily={theme.token('font-mono')}
          fontSize={13}
          lineHeight={20}
          folding
          highlighting
          activeLine
          lineNumbers
          indentGuides
          scrollBeyondLastLine={false}
          search={{ query: findOpen() ? query() : '' }}
          onScroll={(e) => sync.onScroll({
            x: e.offset.x, y: e.offset.y,
            viewHeight: e.size.height, totalHeight: e.contentSize.height,
          })}
          onChange={(e) => applyChange(e.value)}
          onFoldChange={(e) => folds.set(e.folds)}
          onSearchChange={(e) => matchInfo.set({
            count: e.result.count, current: e.result.current ?? null,
          })}
          onSelectionChange={(e) => {
            const head = e.selections[e.selections.length - 1]?.head;
            if (head) {
              props.onCursorChange?.(head.line, head.column);
            }
          }}
          styles={{
            gutter: { backgroundColor: theme.color('bg-raised') },
            lineNumber: { color: theme.color('fg-muted') },
            content: { paddingTop: 8, paddingBottom: 8, backgroundColor: theme.color('bg-raised'), color: ink() },
            line: { color: ink() },
            activeLine: { backgroundColor: theme.color('bg-hover') },
            selection: { backgroundColor: theme.color('bg-active') },
            caret: { backgroundColor: theme.color('accent') },
            activeLineNumber: { color: theme.color('fg-muted') },
            indentGuide: { backgroundColor: theme.color('border-default') },
          }}
        />
        {wide() && (props.showMinimap ?? true) && (
          <OcCodeMinimap
            testID="oc-code-editor-minimap"
            text={() => text()}
            language={() => language()}
            dark={() => theme.id() === 'dark'}
            folds={() => folds()}
            sync={sync}
          />
        )}
      </View>
    </View>
  );
}
