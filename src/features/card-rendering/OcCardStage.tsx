import { cleanup, effect, PanResponder, pixelRatio, signal, untracked, View } from 'nsh';
import type { GestureResponderEvent, ViewStyle, WheelEvent } from 'nsh';
import { OpenCardNative } from 'opencard-native';
import { OcText } from '../../components/base/OcText';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcScaleBar } from './OcScaleBar';
import { SelectionOverlay } from './selectionOverlay';
import type { OverlayGuide, OverlayPoint } from './selectionOverlay';
import { fitCamera, pxPerMm, resizeTableCamera, screenToWorld, stepCamera, wheelPixels, wheelZoomAt, zoomAtPoint } from './cameraMath';
import { useStageHost, type OcCardStageProps } from './stageHost';
import { viewportLifetime } from './viewportLifetime';
import type { Camera } from './cameraMath';
import { snapMove } from './snapGuides';
import type { SnapGuide, SnapRect } from './snapGuides';
import { resolveFlipDuration } from './faceFlip';
import { stageLayers } from './stageLayers';
import type { RasterBatch } from './stageLayers';
import {
  anchorOnScreen, cornersFromGeometry, guideToOverlay, handleScreenPositions, normalize180,
  pointerAngleDeg, previewCorners,
} from './stageGeometry';
import type { NodeGeometry } from './stageGeometry';

// Native card stage: precise camera + 0.25 smoothing + 80ms debounce HD re-raster, 512px physical tiles,
// Under/Active/Over split drag, handles + rotate arm/dial + snap guides, scale bar, 3D flip. Pixels stay in Rust.

export type { OcCardStageValue, OcCardStageProps } from './stageHost';
function readValue<T>(value: T | (() => T) | undefined, fallback: T): T {
  if (typeof value === 'function') return (value as () => T)();
  return value === undefined ? fallback : value;
}
interface StageSummary { mode: string; face: string; widthMm: number; heightMm: number; generation: number }
import type { DragKind, DragState, Preview } from './stageGestures';
import { middlePan, readGeometry, resizeDrag } from './stageGestures';
const FULL_STYLE: ViewStyle = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' };
const HANDLE_NAMES = ['lt', 't', 'rt', 'r', 'rb', 'b', 'lb', 'l'];

export function OcCardStage(props: OcCardStageProps) {
  const handle = OpenCardNative.createCardViewport(), theme = useOcTheme();
  const lifetime = viewportLifetime(handle);
  const host = useStageHost(), exporting = host?.role === 'export', table = host?.role === 'table';
  let entry = untracked(() => host?.entryCamera?.());
  const viewSize = signal({ w: 960, h: 640 }), cardMm = signal(props.cardSizeMm ?? { width: 63, height: 88 });
  const camCur = signal<Camera>(entry ?? { panX: 0, panY: 0, zoom: 1 }), camTarget = signal<Camera>(camCur());
  const layers = stageLayers(camCur, cardMm);
  const geometry = signal<NodeGeometry | null>(null), selectedLocal = signal<string[]>([]);
  const preview = signal<Preview | null>(null), flipping = signal(false), failed = signal('');
  const miniature = host?.role === 'preview' || exporting, comparison = host?.role === 'comparison';
  const isBoardMode = () => !!readValue(props.boardPath, '');
  const readonly = () => miniature || comparison || table || props.readOnlyDocument || host?.readonly?.();
  const interactive = () => !miniature && (props.interactiveViewport ?? (comparison || readValue(props.interactive, true)));
  const insets = () => props.viewportInsets ?? host?.insets?.() ?? {};
  const selection = () => readonly() ? [] : readValue(props.selectedIds, []);
  let drag: DragState | null = null, debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false, laidOut = false, ready = false, rafId = 0, seq = 0, generation = 0;
  let shownFace = 'front', loaded = 0, lastSelectedKey = '';
  const pj = (s: string): unknown => JSON.parse(s);
  function stopSmoothing() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    clearTimeout(debounceTimer);
  }
  cleanup(() => {
    disposed = true; ready = false; drag = null;
    host?.register?.(null);
    seq++;
    stopSmoothing();
    layers.show(null);
    lifetime.close();
  });
  async function fetchTiles(mode: 'split' | 'composite' | 'flip', duration = 0, cam = camCur()) {
    if (!ready || disposed || (entry && !laidOut) || (flipping() && mode !== 'flip')) return;
    const current = ++seq, size = viewSize(), dpr = pixelRatio() || 1;
    const args = [size.w, size.h, dpr, cam.zoom, cam.panX, cam.panY, generation] as const;
    try {
      const raw = await lifetime.render(() => mode === 'split' ? handle.splitTiles(...args) : handle.tiles(...args));
      if (disposed || current !== seq || raw === undefined) return;
      const result = pj(raw) as RasterBatch;
      if (result.generation !== generation) return;
      const batch = { ...result, zoom: cam.zoom, dpr, split: mode === 'split', face: isBoardMode() ? 'board' : shownFace };
      failed.set('');
      if (mode === 'flip') await layers.flip(batch, duration);
      else layers.show(batch);
    } catch (e) {
      if (!disposed && current === seq) failed.set(String(e));
    }
  }
  function scheduleDebouncedTiles() {
    clearTimeout(debounceTimer);
    // Start the target ROI 80 ms after the last input, not 80 ms after
    // smoothing settles. Raster batches carry their zoom independently.
    debounceTimer = setTimeout(() => { void fetchTiles('composite', 0, camTarget()); }, 80);
  }
  function tick() {
    rafId = 0;
    if (disposed) return;
    const next = stepCamera(camCur(), camTarget());
    camCur.set(next.camera);
    if (next.settled) {
      props.onCameraChange?.(next.camera);
    } else rafId = requestAnimationFrame(tick);
  }
  function fitToView() {
    if (entry && !laidOut) return;
    const size = viewSize(), card = cardMm();
    const cam = fitCamera(card.width, card.height, size.w, size.h, exporting ? 0 : miniature ? 6 : host ? 32 : 16, insets());
    camTarget.set(cam);
    if (entry) {
      entry = null;
      if (!theme.reduced()) { rafId = requestAnimationFrame(tick); return; }
    }
    camCur.set(cam);
    props.onCameraChange?.(cam);
  }
  const resetView = () => { stopSmoothing(); fitToView(); void fetchTiles('composite', 0, camTarget()); };
  host?.register?.({
    resetView,
    setCamera(cam) {
      if (!ready || disposed || flipping()) return;
      stopSmoothing(); camCur.set(cam); camTarget.set(cam);
      props.onCameraChange?.(cam); scheduleDebouncedTiles();
    },
    nudge(dx, dy) {
      if (!readonly() && selectedLocal().length === 1) props.onMoveSelection?.(selectedLocal()[0], dx, dy);
    },
  });
  effect(() => { const cam = camCur(); untracked(() => host?.camera?.(cam)); });
  effect(() => {
    if (table) return;
    insets();
    if (ready && laidOut && !disposed) untracked(resetView);
  });
  function applySelection(ids: string[], notify: boolean) {
    selectedLocal.set(ids);
    lastSelectedKey = JSON.stringify(ids);
    const board = isBoardMode();
    const summary = pj(board ? handle.setBoardSelected(ids[0] ?? '') : handle.setSelected(lastSelectedKey)) as StageSummary;
    generation = summary.generation;
    geometry.set(readGeometry(board ? '' : ids[0], handle));
    if (notify) props.onSelectionChange?.(ids);
  }
  effect(() => {
    const root = readValue(props.projectRoot, ''), path = readValue(props.documentPath, '');
    const board = readValue(props.boardPath, ''), instance = readValue(props.instanceId, '');
    const scope = readValue(props.scope, 'project');
    const workspace = props.workspace, id = readValue(props.sessionId, '');
    readValue(props.revision, 0);
    untracked(() => {
      stopSmoothing();
      loaded++; seq++; ready = false; flipping.set(false); drag = null;
      geometry.set(null); preview.set(null); layers.show(null);
      if (!board && !path && !id) return;
      try {
        const face = readValue(props.face, 'front');
        const raw = board && workspace && id ? handle.loadBoardSession(workspace, id, root, '')
          : board ? handle.loadBoard(board, root, '', scope)
          : workspace && id ? handle.loadSession(workspace, id, face, instance, scope)
          : handle.loadCard(path, root, face, instance, scope);
        const summary = pj(raw) as StageSummary;
        ready = true;
        shownFace = face;
        const old = cardMm();
        cardMm.set({ width: summary.widthMm, height: summary.heightMm });
        if (loaded === 1 || old.width !== summary.widthMm || old.height !== summary.heightMm) fitToView();
        applySelection(selection(), false);
        void fetchTiles('composite');
        if (!board && !exporting) handle.prewarmFace(face === 'front' ? 'back' : 'front');
      } catch (e) { failed.set(String(e)); }
    });
  });
  effect(() => {
    const ids = selection();
    if (!ready || flipping() || lastSelectedKey === JSON.stringify(ids)) return;
    untracked(() => {
      applySelection(ids, false);
      if (!drag) void fetchTiles('composite');
    });
  });
  effect(() => {
    const face = readValue(props.face, 'front');
    if (!ready || isBoardMode() || flipping() || face === shownFace) return;
    const duration = resolveFlipDuration(theme.duration(150));
    const token = loaded;
    untracked(() => {
      stopSmoothing();
      try {
        handle.setFace(face);
        shownFace = face;
        applySelection(selection(), false);
        flipping.set(true);
        void fetchTiles('flip', duration).finally(() => {
          if (!disposed && loaded === token) flipping.set(false);
        });
      } catch (e) { failed.set(String(e)); }
    });
  });
  const screenPt = (e: GestureResponderEvent): OverlayPoint => ({ x: e.locationX, y: e.locationY });
  let lastFit = props.fitRequest;
  effect(() => {
    const requested = props.fitRequest, zoom = props.zoom;
    untracked(() => {
      if (!ready || !laidOut || disposed || miniature || table) return;
      if (requested !== lastFit) {
        lastFit = requested;
        fitToView();
        void fetchTiles('composite');
      } else if (zoom && !rafId && Math.abs(zoom - camCur().zoom) > 0.001) {
        const { left = 0, right = 0, top = 0, bottom = 0 } = insets();
        camTarget.set(zoomAtPoint(camCur(), (viewSize().w + left - right) / 2, (viewSize().h + top - bottom) / 2, zoom));
        scheduleDebouncedTiles();
        rafId = requestAnimationFrame(tick);
      }
    });
  });
  let snapTargets: SnapRect[] = [];
  const makeDrag = (kind: DragKind, p: OverlayPoint, extra?: Partial<DragState>): DragState => ({
    kind, handle: extra?.handle ?? '', startX: p.x, startY: p.y, camStart: camCur(), nodeId: extra?.nodeId ?? '',
    geom: extra?.geom ?? null, startWorld: extra?.startWorld ?? screenToWorld(camCur(), p.x, p.y),
    startAngleDeg: extra?.startAngleDeg ?? 0, rotateTotalDeg: extra?.rotateTotalDeg ?? 0,
    snapDxMm: 0, snapDyMm: 0, locks: { x: false, y: false },
  });
  const endDragCleanup = (): void => {
    drag = null; seq++; preview.set(null); };
  const baseCorners = (): [OverlayPoint, OverlayPoint, OverlayPoint, OverlayPoint] | null => {
    const geom = geometry(); return geom ? cornersFromGeometry(geom, camCur()) : null; };
  const overlayCorners = (): [OverlayPoint, OverlayPoint, OverlayPoint, OverlayPoint] | null => {
    const base = baseCorners(), pv = preview();
    return base && pv && drag ? previewCorners(base, pv, drag.kind, drag.handle,
      drag.geom ? anchorOnScreen(drag.geom, camCur()) : undefined) : base;
  };
  const finishDrag = (e: GestureResponderEvent): void => {
    if (!drag) return;
    const finished = drag, p = screenPt(e);
    if (finished.kind === 'pan') {
      endDragCleanup();
      const hit = props.hitBoard ?? host?.hitBoard;
      if (isBoardMode() && hit && !finished.panned && Math.hypot(p.x - finished.startX, p.y - finished.startY) <= 4) {
        const world = screenToWorld(finished.camStart, p.x, p.y);
        const id = hit(world.x, world.y);
        applySelection(id ? [id] : [], true);
        if (id) props.onBlockClick?.(id); else props.onBlankClick?.();
      }
      props.onCameraChange?.(camCur()); scheduleDebouncedTiles(); return;
    }
    if (finished.kind === 'box') {
      const endWorld = screenToWorld(camCur(), p.x, p.y);
      const movedDip = Math.hypot(p.x - finished.startX, p.y - finished.startY);
      endDragCleanup();
      if (movedDip < 4) { applySelection([], true); props.onBlankClick?.(); }
      else if (handle && !isBoardMode()) {
        const lo = finished.startWorld, x = Math.min(lo.x, endWorld.x), y = Math.min(lo.y, endWorld.y);
        try {
          const ids = (pj(handle.boxSelect(x, y, Math.abs(endWorld.x - lo.x), Math.abs(endWorld.y - lo.y))) as { ids: string[] }).ids;
          applySelection(ids, true);
        } catch { /* keep previous selection */ }
      }
      void fetchTiles('composite');
      return;
    }
    if (finished.kind === 'move') {
      const { nodeId, snapDxMm, snapDyMm } = finished;
      endDragCleanup();
      if (nodeId) props.onMoveSelection?.(nodeId, snapDxMm, snapDyMm);
    } else if (finished.kind === 'resize' && finished.geom) {
      const res = resizeDrag(finished, e, snapTargets, false);
      endDragCleanup();
      if (res && (res.dx || res.dy)) props.onResizeSelection?.(finished.nodeId, finished.handle, res.dx, res.dy, res.modifiers);
    } else if (finished.kind === 'rotate' && finished.geom) {
      const deltaDeg = normalize180(finished.rotateTotalDeg - finished.geom.rotationDeg), { nodeId } = finished;
      endDragCleanup();
      props.onRotateSelection?.(nodeId, deltaDeg);
    } else endDragCleanup();
    void fetchTiles('composite');
  };
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => ready && interactive() && !flipping(),
    onMoveShouldSetPanResponder: () => drag !== null,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e: GestureResponderEvent) => {
      if (!interactive() || flipping() || !handle) return;
      stopSmoothing(); camTarget.set(camCur());
      const p = screenPt(e), geom = geometry(), corners = geom ? baseCorners() : null;
      if (isBoardMode() || readonly() || readValue(props.panTool, false)) {
        drag = makeDrag('pan', p); return;
      }
      const positions = corners && geom ? handleScreenPositions(corners, anchorOnScreen(geom, camCur())) : null;
      if (geom && positions && selectedLocal()[0] === geom.id) {
        if (Math.hypot(p.x - positions.knob.x, p.y - positions.knob.y) < 16) {
          drag = makeDrag('rotate', p, { nodeId: geom.id, geom,
            startAngleDeg: pointerAngleDeg(positions.center, p), rotateTotalDeg: geom.rotationDeg });
          void fetchTiles('split'); return;
        }
        for (const name of HANDLE_NAMES) {
          const hp = positions[name];
          if (hp && Math.abs(p.x - hp.x) <= 7 && Math.abs(p.y - hp.y) <= 7) {
            snapTargets = props.snapping === false ? [] : pj(handle.snapTargets()) as SnapRect[];
            drag = makeDrag('resize', p, { handle: name, nodeId: geom.id, geom });
            void fetchTiles('split'); return;
          }
        }
      }
      if (e.modifiers.alt) { drag = makeDrag('pan', p); return; }
      const world = screenToWorld(camCur(), p.x, p.y);
      let hitId = '';
      if (!isBoardMode()) {
        try { hitId = (pj(handle.hitTest(world.x, world.y)) as { id: string | null }).id ?? ''; } catch { hitId = ''; }
      }
      if (hitId) {
        applySelection([hitId], true); props.onBlockClick?.(hitId);
        snapTargets = pj(handle.snapTargets()) as SnapRect[];
        drag = makeDrag('move', p, { nodeId: hitId, geom: geometry(), startWorld: world });
        void fetchTiles('split'); return;
      }
      drag = makeDrag('box', p, { startWorld: world });
    },
    onPanResponderMove: (e: GestureResponderEvent) => {
      if (!drag || flipping()) return;
      const p = screenPt(e), dxDip = p.x - drag.startX, dyDip = p.y - drag.startY;
      if (drag.kind === 'pan') {
        if (isBoardMode() && !drag.panned && Math.hypot(dxDip, dyDip) <= 4) return;
        drag.panned = true;
        const cam = { ...drag.camStart, panX: drag.camStart.panX + dxDip, panY: drag.camStart.panY + dyDip };
        camCur.set(cam); camTarget.set(cam); return;
      }
      if (drag.kind === 'box') {
        preview.set({ dxDip, dyDip, rotateDeltaDeg: 0, guides: [],
          box: { x: Math.min(drag.startX, p.x), y: Math.min(drag.startY, p.y), w: Math.abs(dxDip), h: Math.abs(dyDip) } });
        return;
      }
      if (!drag.geom) { preview.set({ dxDip, dyDip, rotateDeltaDeg: 0, guides: [] }); return; }
      const geom = drag.geom, cam = camCur(), ppm = pxPerMm(cam.zoom);
      if (drag.kind === 'move') {
        const aabb = geom.worldAabb, rect: SnapRect = { x: aabb.x, y: aabb.y, w: aabb.width, h: aabb.height };
        const snapped = snapMove(rect, dxDip / ppm, dyDip / ppm, props.snapping === false ? [] : snapTargets, ppm, drag.locks);
        drag.locks = snapped.locks; drag.snapDxMm = snapped.dx; drag.snapDyMm = snapped.dy;
        preview.set({ dxDip: snapped.dx * ppm, dyDip: snapped.dy * ppm, rotateDeltaDeg: 0,
          guides: props.guides === false ? [] : snapped.guides.map((g: SnapGuide) => guideToOverlay(g, cam)) });
        return;
      }
      if (drag.kind === 'resize') { preview.set(resizeDrag(drag, e, snapTargets, props.guides !== false)?.preview ?? null); return; }
      const pointer = pointerAngleDeg(anchorOnScreen(geom, cam), p);
      let total = normalize180(geom.rotationDeg + normalize180(pointer - drag.startAngleDeg));
      if (e.modifiers.shift) total = normalize180(Math.round(total / 15) * 15);
      drag.rotateTotalDeg = total;
      const deltaDeg = normalize180(total - geom.rotationDeg);
      preview.set({ dxDip: 0, dyDip: 0, rotateDeltaDeg: deltaDeg, guides: [] });
    },
    onPanResponderEnd: (e: GestureResponderEvent) => finishDrag(e),
    onPanResponderRelease: (e: GestureResponderEvent) => finishDrag(e),
    onPanResponderTerminate: () => { endDragCleanup(); void fetchTiles('composite'); },
  });
  effect(() => layers.pose(baseCorners(), overlayCorners(), preview()?.rotateDeltaDeg ?? 0, geometry()?.rotationDeg ?? 0));
  function overlay() {
    const box = preview()?.box, geom = geometry(), corners = overlayCorners();
    if (box) return <View style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h,
      pointerEvents: 'none', borderWidth: 1, borderColor: theme.color('fg-accent'), backgroundColor: theme.color('fg-accent'),
      opacity: 0.25 }} />;
    return geom && corners && !flipping() ? <SelectionOverlay corners={corners} guides={preview()?.guides ?? []}
      origin={anchorOnScreen(geom, camCur())} geometry={geom} camera={camCur()} gesture={preview() ? drag?.kind : undefined}
      onRotate={delta => props.onRotateSelection?.(geom.id, delta)}
      rotationDeg={geom.rotationDeg + (preview()?.rotateDeltaDeg ?? 0)} /> : null;
  }
  const mouse = middlePan(() => ready && interactive() && !flipping() && !drag, (dx, dy) => {
    stopSmoothing();
    const cam = { ...camCur(), panX: camCur().panX + dx, panY: camCur().panY + dy };
    camCur.set(cam); camTarget.set(cam); props.onCameraChange?.(cam); scheduleDebouncedTiles();
  });
  const onWheel = (e: WheelEvent) => {
    if (!ready || !interactive() || flipping() || drag) return;
    const delta = wheelPixels(e.delta.y, e.deltaMode, viewSize().h);
    if (Math.abs(delta) < 0.01) return;
    const x = e.position.x + (table ? camCur().panX : 0), y = e.position.y + (table ? camCur().panY : 0);
    camTarget.set(wheelZoomAt(camTarget(), x, y, delta));
    scheduleDebouncedTiles();
    if (!rafId) rafId = requestAnimationFrame(tick);
  };
  return (
    <View testID={props.testID ?? 'oc-card-stage'} {...(table ? {} : { ...pan.panHandlers, ...mouse, onWheel })}
      onLayout={(e) => {
        const { width: w, height: h } = e.bounds.size;
        if (!w || !h || disposed) return;
        const previous = viewSize();
        viewSize.set({ w, h });
        if (!ready) { laidOut = true; return; }
        if (!laidOut || miniature || comparison) { laidOut = true; return resetView(); }
        if (table) {
          camCur.set(resizeTableCamera(camCur(), previous, viewSize()));
          camTarget.set(resizeTableCamera(camTarget(), previous, viewSize()));
        }
        scheduleDebouncedTiles();
      }}
      style={[FULL_STYLE, { backgroundColor: host ? 'transparent' : theme.color('bg-base'), overflow: 'hidden',
        pointerEvents: miniature ? 'none' : table ? 'box-none' : 'auto' }, props.style]}>
      {host?.role === 'designer' && !flipping() && <View style={{ position: 'absolute', pointerEvents: 'none',
        left: camCur().panX, top: camCur().panY, width: cardMm().width * pxPerMm(camCur().zoom),
        height: cardMm().height * pxPerMm(camCur().zoom), boxShadow: theme.token('shadow-md') }} />}
      {layers.render()}
      {table && <View testID="table-card-hit" {...mouse} onWheel={onWheel} style={{
        position: 'absolute', left: camCur().panX, top: camCur().panY,
        width: cardMm().width * pxPerMm(camCur().zoom), height: cardMm().height * pxPerMm(camCur().zoom) }} />}
      {overlay()}
      {failed() ? <View testID="oc-card-stage-unavailable" style={[FULL_STYLE, { alignItems: 'center', justifyContent: 'center' }]}>
        <OcText color={theme.color('fg-muted')}>{failed()}</OcText></View> : null}
      {!miniature && <OcScaleBar zoom={camCur().zoom} insets={table ? undefined : insets()} inline={table} />}
    </View>
  );
}
