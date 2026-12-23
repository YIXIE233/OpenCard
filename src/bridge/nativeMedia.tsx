import { cleanup, Clipboard, computed, effect, pixelRatio, signal, View } from 'nsh';
import { FileDialog } from 'nsh/desktop';
import { OpenCardNative, OcNativeImage } from 'opencard-native';
import type { OcPdfHandle } from 'opencard-native';
import { PdfPreviewEditor } from '../components/editors/PdfPreviewEditor';
import type { PdfNativePageProps } from '../components/editors/PdfViewerModel';
import { FontPreviewEditor } from '../components/editors/FontPreviewEditor';
import { t } from '../foundation/i18n';
import { fontPhysicalKey } from '../components/editors/FontSpecimenModel';
import type { FontFaceIdentity } from '../components/editors/FontSpecimenModel';
import type { FontSpecimenPort } from '../components/editors/FontSpecimenPort';
import { ImagePreviewEditor } from '../components/editors/ImagePreviewEditor';
import { OcDiffEditor } from '../components/code/OcDiffEditor';
import { OcCardStage } from '../features/card-rendering/OcCardStage';
import { CardDesignEditor } from '../features/card-designer/CardDesignEditor';
import type { CardDesignerPorts, DesignerProjection } from '../features/card-designer/designerPorts';
import { BLUEPRINT_CARD_ID } from '../features/card-designer/gridModel';
import type { CardFace } from '../features/card-designer/gridModel';
import type { DiffSource, GitDiffSession } from '../features/version-control/gitPorts';
import type { EditorTab } from '../features/app-state';
import type { Sessions } from './sessions';
import { basename, imageUrl, join } from './nativeFiles';
import { resolveEditorType } from '../features/workspace/editorResolver';

export function NativePdf(props: { path: string; docs: Sessions }) {
  let closed = false;
  let inFlight = 0;
  let pdf: OcPdfHandle | undefined;
  const release = () => {
    if (closed && !inFlight && pdf) { pdf.dispose(); pdf = undefined; }
  };
  const document = OpenCardNative.openPdf(props.path).then(handle => {
    pdf = handle;
    release();
    return handle;
  });
  cleanup(() => { closed = true; release(); });
  async function loadDocument() {
    const handle = await document;
    if (closed) throw new Error('Document closed');
    const size = JSON.parse(handle.pageSize(0));
    return { pageCount: handle.pageCount(), pageWidthPt: size.widthPt, pageHeightPt: size.heightPt };
  }
  function Page(pageProps: PdfNativePageProps) {
    const frame = signal(0);
    effect(() => {
      const page = pageProps.page, zoom = pageProps.zoomPercent / 100, dpr = pixelRatio() || 1;
      let stale = false;
      ++inFlight;
      void document.then(async handle => {
        if (closed || stale) return;
        const id = await handle.render(page - 1, zoom, dpr);
        if (!closed && !stale && id) frame.set(id);
      }).catch(e => {
        if (!closed && !stale) pageProps.onFailed?.({ page, message: String(e) });
      }).finally(() => { --inFlight; release(); });
      return () => { stale = true; };
    });
    effect(() => {
      const page = pageProps.page;
      let stale = false;
      ++inFlight;
      void document.then(async handle => {
        if (stale || closed) return;
        const data = JSON.parse(await handle.pageText(page - 1));
        if (closed || stale) return;
        pageProps.onReady?.({ page, ...data });
      }).catch(e => {
        if (!closed && !stale) pageProps.onFailed?.({ page, message: String(e) });
      }).finally(() => { --inFlight; release(); });
      return () => { stale = true; };
    });
    return <View testID={pageProps.testID} style={{ flex: 1 }}>
      {!!frame() && <OcNativeImage testID="pdf-raster" frame={frame()} style={{ flex: 1 }} />}
    </View>;
  }
  return <PdfPreviewEditor source={props.path} fileName={basename(props.path)} ports={{
    loadDocument, PdfPage: Page, openWithSystem: path => props.docs.ws.openPath(path),
    async searchDocument(_path, query) {
      ++inFlight;
      try {
        const handle = await document;
        return closed ? [] : JSON.parse(await handle.searchDocument(query));
      } finally { --inFlight; release(); }
    },
    async copyText(text) { await Clipboard.writeText(text); },
    print: path => props.docs.ws.printPdf(path),
    async saveAs(path) {
      const target = await FileDialog.saveFile({ fileName: basename(path) });
      if (target && !closed) await props.docs.ws.savePdfAs(path, target);
    },
  }} />;
}

export function specimenPort(ws?: Sessions['ws']) {
  const handle = OpenCardNative.createFontSpecimen();
  cleanup(() => handle.dispose());
  const keys = new Map<string, { side: number; path: string }>();
  function face(path: string, side = 0): FontFaceIdentity {
    handle.open(side, path, 0);
    const identity = { scopeId: 'specimen:' + side, faceIndex: 0, byteDigest: handle.digest(side), axes: [] };
    keys.set(fontPhysicalKey(identity), { side, path });
    return identity;
  }
  const specimen: FontSpecimenPort = {
    ...(ws ? { listSystemFonts: async () => JSON.parse(await ws.listSystemFonts()) } : {}),
    async renderSpecimen({ identity, sample, plain, baseSizePx, widthPx, dark }) {
      const physicalKey = fontPhysicalKey(identity);
      const entry = keys.get(physicalKey);
      if (!entry) throw new Error('Unknown font identity');
      const { side, path } = entry;
      if (handle.digest(side) !== identity.byteDigest) handle.open(side, path, identity.faceIndex);
      if (plain) {
        const image = JSON.parse(handle.renderSample(side, sample, baseSizePx, widthPx ?? 520, !!dark));
        return { ...image, src: '', familyName: basename(path), physicalKey };
      }
      const frame = handle.render(side, sample);
      return { src: '', frame, width: 960, height: 640, familyName: basename(path), physicalKey };
    },
  };
  return { face, specimen };
}

export function NativeFont(props: { path: string; before?: string; diff?: boolean; docs: Sessions; baseSizePx: number }) {
  const { face, specimen } = specimenPort(props.docs.ws);
  const current = props.path ? face(props.path, 1) : null;
  const diff = props.diff ? {
    before: { label: t('editorUi.before') + ' · ' + basename(props.before || props.path),
      identity: props.before ? face(props.before) : null },
    after: { label: t('editorUi.after') + ' · ' + basename(props.path || props.before || ''), identity: current },
  } : null;
  let source = props.path;
  async function repairFont(identity: FontFaceIdentity) {
    const fileName = basename(source).replace(/\.[^.]+$/, '') + '-repaired.ttf';
    const target = await FileDialog.saveFile({ fileName });
    if (!target) return identity;
    await props.docs.ws.repairFontCopy(source, target);
    source = target;
    return face(target, 1);
  }
  return <FontPreviewEditor identity={current} source={props.path} displayName={basename(props.path)}
    baseSizePx={props.baseSizePx} ports={{ specimen, repairFont: props.diff ? undefined : repairFont }} diff={diff} />;
}

export function RevisionDiff(props: { diff: GitDiffSession; docs: Sessions; tab: EditorTab; fontSize: number }) {
  const { diff, docs } = props;
  const root = (side: DiffSource) => side.kind === 'snapshot' ? side.snapshot.rootPath : docs.root();
  const path = (side: DiffSource) => side.kind === 'empty' ? '' : join(root(side), diff.path);
  const before = path(diff.left), after = path(diff.right);
  const text = (side: DiffSource) => side.kind === 'text' ? side.content :
    path(side) && docs.ws.fileKind(path(side)) ? docs.ws.readFile(path(side)) : '';
  if (diff.editor === 'FontDiffView') return <NativeFont path={after} before={before} docs={docs} baseSizePx={props.fontSize * 4} diff />;
  if (diff.editor === 'ImageDiff') {
    const view = docs.get(props.tab).view;
    return <ImagePreviewEditor before={{ src: imageUrl(before) }} after={{ src: imageUrl(after) }}
      fileName={basename(diff.path)} initialView={view.image} onViewChange={state => { view.image = state; }} />;
  }
  if (diff.editor === 'CardDiff') {
    const face = signal<CardFace>('front'), card = signal(BLUEPRINT_CARD_ID);
    const selected = signal<readonly string[]>([]);
    const revision = (side: DiffSource) => side.kind === 'snapshot' ? side.snapshot.revision : side.kind;
    const summary = (side: DiffSource) => computed<DesignerProjection | undefined>(() =>
      path(side) ? JSON.parse(OpenCardNative.designerSnapshot(root(side), diff.path, face())) : undefined);
    const left = summary(diff.left), right = summary(diff.right);
    const ports: CardDesignerPorts = {
      read() {
        const a = left(), b = right();
        const fields = (['title', 'version', 'widthMm', 'heightMm'] as const)
          .filter(key => a?.[key] !== b?.[key])
          .map(key => ({ label: key, before: a?.[key]?.toString(), after: b?.[key]?.toString() }));
        return { ...(b ?? a)!, face: face(), cardId: card(), selected: selected(),
          comparison: { before: revision(diff.left), after: revision(diff.right), fields } };
      },
      dispatch(intent) {
        if (intent.type === 'flip') { face.set(intent.face); selected.set([]); }
        if (intent.type === 'selectCard') card.set(intent.cardId);
        if (intent.type === 'selectBlocks') selected.set(intent.ids);
      },
      viewport(view) {
        const side = view.side === 'before' ? diff.left : diff.right;
        if (side.kind === 'empty') return <View style={{ flex: 1 }} />;
        return <OcCardStage documentPath={path(side)} projectRoot={root(side)} face={face}
          instanceId={() => card() === BLUEPRINT_CARD_ID ? '' : card()} zoom={view.options.zoom} fitRequest={view.options.fitRequest}
          revision={view.revision} interactiveViewport readOnlyDocument onCameraChange={cam => view.onZoom(cam.zoom)} />;
      },
      grid: { rows: () => [], columns: () => [], readCell() { throw new Error('Read-only diff'); }, dispatch() {} },
      inspector: () => ({ fields: [], disabled: true, onIntent() {} }), prepareDialog: () => null,
    };
    return <CardDesignEditor ports={ports} interactiveViewport readOnlyDocument />;
  }
  return <OcDiffEditor oldValue={text(diff.left)} newValue={text(diff.right)} title={diff.path}
    language={resolveEditorType(diff.path).language} showMinimap />;
}
