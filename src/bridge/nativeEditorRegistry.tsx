import { computed, signal, View } from 'nsh';
import { OcButton, OcText } from '../components';
import { t } from '../foundation/i18n';
import { OcCodeEditor } from '../components/code/OcCodeEditor';
import { GitignoreEditor } from '../components/editors/GitignoreEditor';
import { ImagePreviewEditor } from '../components/editors/ImagePreviewEditor';
import { MarkdownPreviewEditor } from '../components/editors/MarkdownPreviewEditor';
import { parseMarkdownProjectIconReference } from '../components/editors/MarkdownModel';
import { parseProjectIconSeries } from '../components/editors/ProjectIconModel';
import { UnsupportedFileEditor } from '../components/editors/UnsupportedFileEditor';
import { OcstateEditor } from '../features/ocstate/OcstateEditor';
import { applyOcstateIntent } from '../features/ocstate/ocstateIntents';
import { buildOcstateProjection } from '../features/ocstate/ocstateScene';
import { OcCardStage } from '../features/card-rendering/OcCardStage';
import type { EditorRegistry, EditorSlot } from '../features/shell/ports';
import type { ShellController } from '../features/shell/controller';
import { resolveEditorType } from '../features/workspace/editorResolver';
import { resolveWorkspacePath } from '../features/workspace/workspacePaths';
import { markdown } from './markdown';
import { dirname, imageUrl } from './nativeFiles';
import { NativeDesigner } from './nativeDesigner';
import { NativeFont, NativePdf, RevisionDiff } from './nativeMedia';
import { Config, Dictionary, Fonts, Icons, Blocks, Packages } from './nativeResources';
import type { Context } from './nativeResources';
import type { Sessions } from './sessions';

function Board(props: Context) {
  const { docs, slot } = props;
  const doc = docs.get(slot.tab);
  const source = () => ({
    format: doc.field('format'), version: doc.field('version'), root: doc.field('root', true),
    objects: doc.field('objects'), entities: doc.field('entities'),
  });
  const projection = computed(() => buildOcstateProjection(source(), { rev: doc.info()!.rev, fileName: slot.tab.title }));
  return <OcstateEditor projection={projection()} ports={{
    dispatch(intent) {
      const next = applyOcstateIntent(source(), intent);
      if (!next.ok) return { status: 'rejected', code: next.code, message: next.message };
      try {
        if (intent.type !== 'select-entity') doc.set(['entities'], next.document.entities);
        return { status: 'committed', rev: doc.info()!.rev };
      } catch (e) { return { status: 'rejected', code: 'conflict', message: String(e) }; }
    },
  }} stage={v => <OcCardStage boardPath={doc.absolute} workspace={docs.ws} sessionId={doc.id} projectRoot={slot.project}
    revision={() => doc.info()!.rev} selectedIds={() => v.selectedEntityId ? [v.selectedEntityId] : []}
    onBlockClick={v.onSelect} onBlankClick={() => v.onSelect(null)} onRotateSelection={v.onRotate} />} />;
}

function Code(props: Context) {
  const { docs, slot } = props;
  const doc = docs.get(slot.tab);
  const { language } = resolveEditorType(slot.tab.path, slot.project);
  const code = () => <OcCodeEditor value={doc.text()} filename={slot.tab.title} language={language} showMinimap
    testID="native-code" onChange={doc.update} onCursorChange={(line, column) => doc.cursor.set({ line, column })} />;
  if (!/\.(md|markdown)$/i.test(slot.tab.path)) return code();
  const preview = signal(false);
  const icon = (key: string) => {
    const ref = parseMarkdownProjectIconReference('icon:' + key);
    if (!ref) return null;
    const series = parseProjectIconSeries(JSON.parse(docs.ws.readIcons()).iconSeries);
    const entry = series?.find(s => s.key === ref.seriesKey)?.icons.find(i => i.iconKey === ref.iconKey);
    return entry ? { name: entry.name, src: imageUrl(resolveWorkspacePath(slot.project, entry.source)), tint: entry.tint } : null;
  };
  const model = computed(() => markdown(doc.text(), doc.status().rev, icon));
  const local = (path: string) => resolveWorkspacePath(dirname(doc.absolute), path);
  return <View style={{ flex: 1 }}>
    <OcButton label={preview() ? 'Code' : 'Markdown'} onPress={() => preview.update(v => !v)} />
    {preview() ? <MarkdownPreviewEditor document={model} resolveImageSrc={path => imageUrl(local(path))}
      onExternalUrl={url => void props.shell.run(() => docs.ws.openExternalUrl(url))}
      onLinkPress={path => slot.open(local(path))} /> : code()}
  </View>;
}

export function nativeEditorRegistry(docs: Sessions, shell: () => ShellController): EditorRegistry {
  const { ws } = docs;
  function route(slot: EditorSlot) {
    const tab = slot.tab;
    const path = docs.path(tab);
    const context = { docs, shell: shell(), slot };
    switch (tab.editorId) {
      case 'monaco': return <Code {...context} />;
      case 'card-designer': return <NativeDesigner {...context} />;
      case 'ocstate-editor': return <Board {...context} />;
      case 'image-preview': {
        const view = docs.get(tab).view;
        return <ImagePreviewEditor src={imageUrl(path)} fileName={tab.title} initialView={view.image}
          onViewChange={state => { view.image = state; }} />;
      }
      case 'pdf-preview': return <NativePdf path={path} docs={docs} />;
      case 'font-preview': return <NativeFont path={path} docs={docs} baseSizePx={4 * shell().store.state().settings.baseFontSize} />;
      case 'project-config': return <Config {...context} />;
      case 'font-registry': return <Fonts {...context} />;
      case 'icon-registry': return <Icons {...context} />;
      case 'custom-block-registry': return <Blocks {...context} />;
      case 'dictionary': return <Dictionary {...context} />;
      case 'package-manifest': case 'package-manager': return <Packages {...context} />;
      case 'gitignore': {
        const doc = docs.get(tab);
        return <GitignoreEditor content={doc.text()} onIntent={i => { if (i.kind === 'update-content') doc.update(i.content); }} />;
      }
      default: return <UnsupportedFileEditor path={path} port={{
        async readTextFile(file) { return ws.readFile(file); },
        async openWithDefaultApp(file) { ws.openPath(file); },
      }} />;
    }
  }
  function editor(slot: EditorSlot) {
    const { tab } = slot;
    const fontSize = () => shell().store.state().settings.baseFontSize;
    const revision = docs.diffs.get(tab.id);
    if (revision) return <RevisionDiff docs={docs} diff={revision} tab={tab} fontSize={fontSize()} />;
    const content = () => {
      try {
        const doc = docs.get(tab);
        const diff = doc.comparison();
        if (!diff) return route(slot);
        return <View style={{ flex: 1, minHeight: 0 }} testID="file-comparison">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <OcText mono testID="comparison-revision">{diff.beforeLabel}</OcText>
            <OcText>{t('versionControl.diffViewer.diskVersion')}</OcText>
            <OcButton testID="comparison-exit" icon="mdiArrowLeft" iconOnly variant="ghost"
              accessibilityLabel={t('versionControl.diffViewer.exitComparison')}
              onPress={() => void shell().run(() => doc.setComparison())} />
          </View>
          <RevisionDiff docs={docs} diff={diff} tab={tab} fontSize={fontSize()} />
        </View>;
      } catch (e) { console.error(String(e)); return <OcText testID="editor-error">{String(e)}</OcText>; }
    };
    return <View style={{ flex: 1, minHeight: 0, minWidth: 0 }}>{content()}</View>;
  }
  return {
    monaco: editor, 'card-designer': editor, 'ocstate-editor': editor, 'image-preview': editor, 'pdf-preview': editor,
    'project-config': editor, 'font-registry': editor, 'icon-registry': editor, 'custom-block-registry': editor,
    'package-manifest': editor, 'package-manager': editor, 'font-preview': editor, 'unsupported-file': editor,
    gitignore: editor, dictionary: editor,
  };
}
