import { cleanup, effect, pixelRatio, signal, View } from 'nsh';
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
import type { DiffSource, GitDiffSession } from '../features/version-control/gitPorts';
import type { Sessions } from './sessions';
import { basename, join, normalize } from './nativeFiles';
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
      const page = pageProps.page, query = pageProps.query ?? '';
      let stale = false;
      ++inFlight;
      void document.then(async handle => {
        if (stale || closed) return;
        const size = JSON.parse(handle.pageSize(page - 1));
        const data = JSON.parse(await handle.search(query, page - 1));
        if (closed || stale) return;
        const runs = data.hits.map(({ text, rect }: { text: string; rect: [number, number, number, number] }) => ({
          text, x: rect[0], y: size.heightPt - rect[3], width: rect[2] - rect[0], height: rect[3] - rect[1],
        }));
        pageProps.onReady?.({ page, ...size, text: runs.map((r: { text: string }) => r.text).join(''), runs });
      }).catch(e => {
        if (!closed && !stale) pageProps.onFailed?.({ page, message: String(e) });
      }).finally(() => { --inFlight; release(); });
      return () => { stale = true; };
    });
    return <View testID={pageProps.testID} style={{ flex: 1 }}>
      {!!frame() && <OcNativeImage testID="pdf-raster" frame={frame()} style={{ flex: 1 }} />}
    </View>;
  }
  return <PdfPreviewEditor source={props.path} fileName={basename(props.path)} initialZoom={78}
    ports={{ loadDocument, PdfPage: Page, openWithSystem: path => props.docs.ws.openPath(path) }} />;
}

export function specimenPort() {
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
    async renderSpecimen({ identity, sample }) {
      const physicalKey = fontPhysicalKey(identity);
      const entry = keys.get(physicalKey);
      if (!entry) throw new Error('Unknown font identity');
      const { side, path } = entry;
      if (handle.digest(side) !== identity.byteDigest) handle.open(side, path, identity.faceIndex);
      const frame = handle.render(side, sample);
      return { src: '', frame, width: 960, height: 640, familyName: basename(path), physicalKey };
    },
  };
  return { face, specimen };
}

export function NativeFont(props: { path: string; before?: string; diff?: boolean }) {
  const { face, specimen } = specimenPort();
  const current = props.path ? face(props.path, 1) : null;
  const diff = props.diff ? {
    before: { label: t('editorUi.before'), identity: props.before ? face(props.before) : null },
    after: { label: t('editorUi.after'), identity: current },
  } : null;
  return <FontPreviewEditor identity={current} source={props.path} displayName={basename(props.path)} ports={{ specimen }} diff={diff} />;
}

export function imageUrl(path: string) {
  return path ? encodeURI('file://' + (path.startsWith('/') ? '' : '/') + normalize(path)).replace(/#/g, '%23') : '';
}

export function RevisionDiff(props: { diff: GitDiffSession; docs: Sessions }) {
  const { diff, docs } = props;
  const root = (side: DiffSource) => side.kind === 'snapshot' ? side.snapshot.rootPath : docs.root();
  const path = (side: DiffSource) => side.kind === 'empty' ? '' : join(root(side), diff.path);
  const before = path(diff.left), after = path(diff.right);
  const text = (side: DiffSource) => side.kind === 'text' ? side.content :
    path(side) && docs.ws.fileKind(path(side)) ? docs.ws.readFile(path(side)) : '';
  if (diff.editor === 'FontDiffView') return <NativeFont path={after} before={before} diff />;
  if (diff.editor === 'ImageDiff') return <ImagePreviewEditor before={{ src: imageUrl(before) }} after={{ src: imageUrl(after) }} />;
  if (diff.editor === 'CardDiff') return <View style={{ flex: 1, flexDirection: 'row' }}>
    {[diff.left, diff.right].map(side => <View style={{ flex: 1 }}>
      {!!path(side) && <OcCardStage documentPath={path(side)} projectRoot={root(side)} interactive={false} />}
    </View>)}
  </View>;
  return <OcDiffEditor oldValue={text(diff.left)} newValue={text(diff.right)} title={diff.path}
    language={resolveEditorType(diff.path).language} showMinimap />;
}
