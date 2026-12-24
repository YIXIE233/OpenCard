import { batch, cleanup, computed, effect, signal, View } from 'nsh';
import type { KeyEvent, ViewRef } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcTreeApi } from '../../components/standard/OcTree';
import { OcDock, resolveDockGeometry } from '../../components/standard/OcDock';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcContextMenu, useOcContextMenu } from '../../components/standard/OcContextMenu';
import { fitCamera, tablePreviewInsets } from '../card-rendering/cameraMath';
import type { Camera } from '../card-rendering/cameraMath';
import { useStageHost } from '../card-rendering/stageHost';
import type { StageControls, StageHost } from '../card-rendering/stageHost';
import { CardInfo, CdePreview, CdeTablePreviewInfo, DotGrid } from './CdeCanvas';
import { CdeHeaderBar } from './CdeHeaderBar';
import { CdeLeftLayersPanel } from './CdeLeftLayersPanel';
import { CdeStructurePanel } from './CdeStructurePanel';
import { CdeRightInspectorPanel } from './CdeRightInspectorPanel';
import { CdeToolbar } from './CdeToolbar';
import { CdeDiffOverlay } from './CdeDiffOverlay';
import type { DiffMode } from './CdeDiffOverlay';
import { CdeBottomTableDrawer } from './CdeBottomTableDrawer';
import { CdeIssuesPanel } from './CdeIssuesPanel';
import { DesignerDialogs } from './dialogs/DesignerDialogs';
import type { DesignerDialogKind, DesignerDialogPorts } from './dialogs/ports';
import { shortcuts } from './designerShortcuts';
import type {
  CardDesignEditorProps, DesignerApi, DesignerIntent, DesignerIssue, DialogOpener, ViewportOptions, ViewportSlotProps,
} from './designerPorts';
import type { CardFace, GridApi, GridPorts } from './gridModel';
import { BLUEPRINT_CARD_ID } from './gridModel';
import { schemaRows } from './gridMenus';

export function CardDesignEditor(props: CardDesignEditorProps) {
  const theme = useOcTheme();
  const state = computed(() => props.ports.read());
  const frozen = () => !!state().comparison || !!state().readonly || !!props.readOnlyDocument;
  const tableOpen = signal(false);
  const previewBackground = signal<ViewportOptions['background']>(props.initialPreviewBackground ?? 'checker');
  // Selecting another face/card changes the projection, not the mounted grid or its edit session.
  const table = computed(() => tableOpen() && !state().comparison);
  const issues = signal(false);
  const menu = useOcContextMenu();
  const viewportSize = signal({ width: 960, height: 600 });
  const origin = signal<{ x: number; y: number } | null>(null);
  const measured = computed(() => origin() !== null);
  let workspace: ViewRef | null = null;
  const measureOrigin = async () => {
    const node = workspace;
    const box = await node?.measure();
    if (box && node === workspace && (origin()?.x !== box.pagePosition.x || origin()?.y !== box.pagePosition.y)) {
      origin.set(box.pagePosition);
    }
  };
  const dialog = signal<{ kind: DesignerDialogKind; ports: DesignerDialogPorts } | null>(null);
  const status = signal('');
  const statusSeq = signal(0);
  const mode = signal<DiffMode>('split');
  const divider = signal(0.5);
  const options = signal<ViewportOptions>({
    zoom: 1, fitRequest: 0, grid: false, guides: true,
    snapping: props.alignmentSnappingEnabledByDefault ?? true, slotFrames: false, background: 'checker',
  });
  const trees: Partial<Record<'instance' | 'block', OcTreeApi>> = {};
  const Stage = props.ports.viewport;
  let generation = 0;
  let gridApi: GridApi | null = null;
  let pendingReveal: ((api: GridApi) => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const statusIcon = signal('');
  const flash = (message: string, icon = '') => {
    if (timer !== undefined) clearTimeout(timer);
    batch(() => { status.set(message); statusIcon.set(icon); statusSeq.update(n => n + 1); });
    timer = setTimeout(() => status.set(''), 1200);
  };
  const send = (intent: DesignerIntent) => {
    if (frozen() && !['selectCard', 'selectBlocks', 'flip', 'navigateIssue', 'export'].includes(intent.type)) return;
    props.ports.dispatch(intent);
  };
  const open: DialogOpener = async (kind, blockId) => {
    if (frozen()) return;
    gridApi?.finishEdit();
    const ticket = ++generation;
    try {
      const ports = await props.ports.prepareDialog(kind, blockId);
      if (ticket === generation && !frozen() && ports?.[kind]) dialog.set({ kind, ports });
    } catch (error) {
      if (ticket === generation) flash(String(error));
    }
  };
  const change = (update: Partial<ViewportOptions>) => options.update(previous => ({ ...previous, ...update }));
  const zoom = (value: number) => {
    if (Number.isFinite(value)) change({ zoom: Math.min(20, Math.max(0.1, value)) });
  };
  let controls: StageControls | null = null;
  const zoomBy = (factor: number) => controls ? controls.zoomBy(factor) : zoom(options().zoom * factor);
  const fit = () => change({ fitRequest: options().fitRequest + 1 });
  const snap = () => {
    const snapping = !options().snapping;
    change({ snapping });
    flash(t('cardDesigner.viewportStatus.' + (snapping ? 'snappingEnabled' : 'snappingDisabled')), snapping ? 'mdiMagnetOn' : 'mdiMagnet');
  };
  const flip = (face: CardFace = state().face === 'front' ? 'back' : 'front') => {
    if (state().face === face) return;
    gridApi?.finishEdit();
    send({ type: 'flip', face, durationMs: theme.duration(150) });
    flash(t('cardDesigner.viewportStatus.' + (face === 'front' ? 'switchedToFront' : 'switchedToBack')),
      face === 'front' ? 'mdiFlipToFront' : 'mdiFlipToBack');
  };
  const toggleDiff = () => {
    mode.set(mode() === 'split' ? 'side-by-side' : 'split');
    flash(t('cardDesigner.viewportStatus.' + (mode() === 'split' ? 'diffSplit' : 'diffSideBySide')));
  };
  const setDivider = (value: number) => {
    mode.set('split');
    divider.set(Math.max(0, Math.min(1, value)));
  };
  const viewport = computed<Omit<ViewportSlotProps, 'revision' | 'side'>>(() => ({
    face: state().face, cardId: state().cardId, selected: state().selected, options: options(),
    readonly: frozen() || table(), readOnlyDocument: frozen() || table(), interactiveViewport: props.interactiveViewport ?? true,
    onSelect: (ids: readonly string[]) => send({ type: 'selectBlocks', ids }),
    onStatus: flash, onZoom: zoom,
  }));
  const grid: GridPorts = {
    rows: () => schemaRows(props.ports.grid.rows(), state().layers),
    columns: () => {
      const excluded = new Set(state().instances.filter(i => i.excludeFromExport).map(i => i.id));
      return props.ports.grid.columns().map(column => ({
        ...column, excludeFromExport: column.excludeFromExport ?? excluded.has(column.cardId),
      }));
    },
    rowChoices: row => props.ports.grid.rowChoices?.(row) ?? [],
    configureRow: props.ports.grid.configureRow ? (row, key) => props.ports.grid.configureRow?.(row, key) : undefined,
    clearCell: props.ports.grid.clearCell ? cell => props.ports.grid.clearCell?.(cell) : undefined,
    pickResource: props.ports.grid.pickResource ? cell => props.ports.grid.pickResource?.(cell) : undefined,
    columnAction(column, action, name) {
      const id = column.cardId;
      if (frozen()) return;
      if (props.ports.grid.columnAction) return props.ports.grid.columnAction(column, action, name);
      if (id === BLUEPRINT_CARD_ID) {
        if (action === 'duplicate') send({ type: 'addInstance' });
      } else if (action === 'rename' && name) send({ type: 'rename', target: 'instance', id, name });
      else if (action === 'exclude') send({ type: 'excludeFromExport', id, exclude: !column.excludeFromExport });
      else if (action === 'duplicate' || action === 'delete') send({ type: 'instance', id, action });
    },
    readCell: cell => props.ports.grid.readCell(cell),
    dispatch(intent) {
      if (intent.type === 'importWorkbook') open('workbook');
      else if (intent.type === 'addInstance') send({ type: 'addInstance' });
      else if (intent.type === 'select') send({ type: 'selectCard', cardId: intent.cardId });
      else props.ports.grid.dispatch(intent);
    },
  };
  const registerGrid = (api: GridApi | null) => {
    gridApi = api;
    if (!api || !pendingReveal) return;
    const reveal = pendingReveal;
    pendingReveal = undefined;
    queueMicrotask(() => { if (gridApi === api) reveal(api); });
  };
  const api: DesignerApi = {
    revealCell(cell, offset) {
      if (state().comparison) return;
      const reveal = (target: GridApi) => target.revealCell(cell.cardId, cell.blockId, cell.fieldKey, offset);
      if (gridApi) reveal(gridApi);
      else { pendingReveal = reveal; tableOpen.set(true); }
    },
    shortcut: shortcuts({
      read: state, table, blocked: () => !!dialog(), send, fit, flip, toggleDiff, divider: setDivider,
      zoomBy, snap,
      rename: (kind, id) => trees[kind]?.beginRename(id),
    }),
  };
  const navigate = (issue: DesignerIssue) => {
    send({ type: 'navigateIssue', id: issue.id });
    issues.set(false);
    if (issue.cell) api.revealCell(issue.cell, issue.characterOffset);
  };
  const treeShortcut = (scope: 'instance-tree' | 'structure-tree' | 'canvas') => (event: KeyEvent) => {
    if (event.isComposing || event.modifiers.alt || ('defaultPrevented' in event && event.defaultPrevented)) return;
    if (scope === 'canvas' && !frozen() && !dialog() && !table() && !event.modifiers.control && !event.modifiers.platform) {
      const delta = event.modifiers.shift ? 10 : 1;
      const dx = event.key === 'ArrowLeft' ? -delta : event.key === 'ArrowRight' ? delta : 0;
      const dy = event.key === 'ArrowUp' ? -delta : event.key === 'ArrowDown' ? delta : 0;
      if (dx || dy) return controls?.nudge(dx, dy);
    }
    api.shortcut(scope, event.key, event.modifiers.control || event.modifiers.platform, event.modifiers.shift);
  };
  effect(() => {
    props.registerApi?.(api);
    return () => props.registerApi?.(null);
  });
  cleanup(() => {
    generation++;
    if (timer !== undefined) clearTimeout(timer);
  });

  const dockConfig = { collapsedExtent: 0, minExtent: 280, maxExtent: 420,
    expandDragThreshold: 28, collapseDragThreshold: 70, floatingGap: 6 };
  const dock = (side: 'left' | 'right') => {
    const extent = signal(280), top = signal<number | null>(null);
    let expanded = 280;
    const name = side === 'left' ? 'Left' : 'Right';
    return {
      side, ...dockConfig, topMinHeight: 160, bottomMinHeight: 160, splitGap: 8, responsiveMinStageWidth: 720,
      get stageWidth() { return viewportSize().width; },
      get extent() { return extent(); },
      get topSize() { return top() ?? (viewportSize().height - 20) / 2; },
      widthLabel: t('cardDesigner.layout.resize' + name + 'Sidebar'), splitLabel: t('cardDesigner.layout.resize' + name + 'Split'),
      onUpdateExtent(value: number) { extent.set(value); if (value >= 280) expanded = value; },
      onUpdateTopSize: top.set, onToggleCollapse() { extent.set(extent() ? 0 : expanded); },
    };
  };
  const left = dock('left'), right = dock('right');
  const insets = computed(() => ({
    left: resolveDockGeometry('left', left.extent, dockConfig).viewportInset,
    right: resolveDockGeometry('right', right.extent, dockConfig).viewportInset,
  }));
  const current = signal<Camera | null>(null);
  const tableInsets = computed(() => tablePreviewInsets(viewportSize().width, viewportSize().height, origin() ?? { x: 0, y: 0 }));
  const tableTitle = computed(() => table()
    ? props.ports.grid.columns().find(c => c.cardId === state().cardId)?.label ?? t('cardDesigner.dataTable.blueprint') : '');
  const canExportWorkbook = computed(() => table() && props.ports.grid.rows().some(row => row.kind === 'field-row'));
  const maxInfoZoom = computed(() => fitCamera(state().widthMm, state().heightMm,
    viewportSize().width, viewportSize().height, 32, insets()).zoom * 1.25);
  const camera = () => current() ?? fitCamera(state().widthMm, state().heightMm,
    viewportSize().width, viewportSize().height, 32, table() ? tableInsets() : insets(), table() ? 'target' : 'client');
  const resize = async (width: number, height: number) => {
    if (frozen()) return;
    const rev = state().rev;
    try {
      const port = (await props.ports.prepareDialog('dimensions'))?.dimensions;
      if (port && !frozen() && rev === state().rev) port.onApply({ width, height, presetId: null });
    } catch (e) { flash(String(e)); }
  };
  const tableHost: StageHost = { role: 'table', camera: current.set, insets: tableInsets, entryCamera: current };
  const host: StageHost = {
    entryCamera: current,
    role: 'designer', insets, camera: current.set, register: api => { controls = api; }, readonly: frozen,
    positionOnMove: () => props.showSelectionPositionOnMove ?? true, sizeOnResize: () => props.showSelectionSizeOnResize ?? true,
    selection(geom) {
      const block = state().layers.find(l => l.id === geom.id);
      if (!block || frozen() || block.locked || state().selected.length !== 1) return null;
      const action = (key: string, label: string, icon: string) => <OcButton size="sm" iconOnly icon={icon}
        accessibilityLabel={t('cardDesigner.selectionActions.' + label)} onPress={() => api.shortcut('canvas', key)} />;
      return <View testID="cde-selection-actions" style={{ flexDirection: 'row', alignItems: 'center', padding: 5, gap: 1,
        backgroundColor: theme.color('bg-surface', 0.88), borderRadius: 6, boxShadow: theme.token('shadow-md') }}>
        {block.type === 'text-block' && props.editText && <OcButton size="sm" iconOnly icon="mdiFormatText"
          accessibilityLabel={t('cardDesigner.selectionActions.editRichText')} onPress={props.editText} />}
        {action('f', 'fillParent', 'mdiArrowExpandAll')}{action('c', 'centerInParent', 'mdiImageFilterCenterFocus')}
        {action('i', 'inset', 'mdiArrowCollapse')}{action('o', 'outset', 'mdiArrowExpand')}
        <OcText size="xs" truncate style={{ maxWidth: 100 }}>{block.label}</OcText>
      </View>;
    },
  };
  const canvasMenu = () => [
    { key: 'fit', title: t('cardDesigner.shortcuts.fitViewport') },
    { key: 'flip', title: t('cardDesigner.view.' + (state().face === 'front' ? 'switchToBack' : 'switchToFront')) },
    { key: 'dimensions', title: t('cardDesigner.info.title'), disabled: frozen() },
    { key: 'combination', title: t('cardDesigner.combination.open'), disabled: frozen() },
  ];
  return <View testID="card-design-editor" style={{ flex: 1, minHeight: 0, backgroundColor: theme.color('bg-surface') }}>
    <CdeHeaderBar state={state()} frozen={frozen()} table={table()} issues={issues()}
      toggleTable={() => { gridApi?.finishEdit(); tableOpen.set(!table()); }}
      toggleIssues={() => issues.set(!issues())}
      export={() => { gridApi?.finishEdit(); send({ type: 'export' }); }}
      canExportWorkbook={canExportWorkbook()}
      exportWorkbook={() => { gridApi?.finishEdit(); props.ports.grid.dispatch({ type: 'exportWorkbook' }); }}
      importWorkbook={() => open('workbook')} />
    <View testID="cde-workspace" ref={node => { workspace = node; }}
      style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden', borderRadius: theme.number('radius-surface') }}
      onLayout={e => { viewportSize.set(e.bounds.size); void measureOrigin(); }}>
      {table() ? <>
        <CdeBottomTableDrawer ports={grid} registerApi={registerGrid} readonly={frozen()}
          onCellSelect={(id, face) => {
            if (face && face !== state().face) flip(face);
            if (id !== state().cardId) send({ type: 'selectCard', cardId: id });
          }}
          fieldMenuMode={props.dataTableFieldMenuMode} />
        <View testID="cde-stage-table-preview" onLayout={measureOrigin}
          style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'box-none' }}>
          {measured() && <useStageHost.Provider value={tableHost}>
            <Stage {...viewport()} readonly revision={state().rev} side="current" selected={[]} onSelect={() => undefined}
              onZoom={() => undefined} />
          </useStageHost.Provider>}
          {measured() && camera().zoom <= maxInfoZoom() &&
            <CdeTablePreviewInfo cardName={tableTitle()} widthMm={state().widthMm} camera={camera()} />}
        </View>
      </> : <>
        <View testID="cde-stage" focusable style={{ flex: 1, minHeight: 0, overflow: 'hidden', backgroundColor: theme.color('bg-raised') }}
          onKeyDown={treeShortcut('canvas')} onContextMenu={event => menu.trigger(event, canvasMenu, key => {
            if (key === 'fit') fit();
            if (key === 'flip') flip();
            if (key === 'dimensions' || key === 'combination') open(key);
          })}>
          {(props.dotGridSpacingMm ?? 5) > 0 && <DotGrid spacing={props.dotGridSpacingMm ?? 5} size={viewportSize()} />}
          {state().comparison
            ? <View style={{ flex: 1, marginLeft: insets().left, marginRight: insets().right, marginBottom: 50 }}>
                <CdeDiffOverlay stage={Stage} viewport={viewport()} revisions={state().comparison!} mode={mode()}
                  divider={divider()} setDivider={setDivider} toggle={toggleDiff} />
              </View>
            : <useStageHost.Provider value={host}><Stage {...viewport()} revision={state().rev} side="current" /></useStageHost.Provider>}
          {!state().comparison && <CardInfo state={state()} camera={camera()} frozen={frozen()} resize={resize}
            visible={!state().selected.length && camera().zoom <= maxInfoZoom()} />}
          <CdeToolbar snapping={options().snapping} face={state().face} scale={current()?.zoom ?? options().zoom}
            zoomBy={zoomBy} fit={fit} snap={snap} flip={() => flip()}
            insets={insets()} status={status()} statusIcon={statusIcon()} statusSeq={statusSeq()} />
          <OcContextMenu menu={menu} />
        </View>
        <OcDock {...left} extent={left.extent} stageWidth={left.stageWidth} topSize={left.topSize}
          top={<CdeLeftLayersPanel state={state()} frozen={frozen()} send={send} open={open}
            registerTree={tree => { trees.instance = tree; }} shortcut={treeShortcut('instance-tree')} />}
          bottom={!state().comparison ? <CdePreview stage={Stage} viewport={viewport()} state={state()}
            background={previewBackground()} onBackground={value => {
              previewBackground.set(value);
              props.onPreviewBackgroundChange?.(value);
            }}
            zoomByWheelAt={(x, y, delta) => controls?.zoomByWheelAt(x, y, delta)}
            camera={camera()} size={viewportSize()} setCamera={cam => controls?.setCamera(cam)} /> : undefined} />
        <OcDock {...right} extent={right.extent} stageWidth={right.stageWidth} topSize={right.topSize}
          top={<CdeStructurePanel state={state()} frozen={frozen()}
            selectionBehavior={props.structureTreeSelectionBehavior}
            scrollToSelection={props.structureTreeScrollToSelection ?? true} send={send} open={open}
            registerTree={tree => { trees.block = tree; }} shortcut={treeShortcut('structure-tree')} />}
          bottom={<CdeRightInspectorPanel inspector={props.ports.inspector()} comparison={state().comparison}
            state={state()} send={send} open={open} frozen={frozen()} />} />
      </>}
    </View>
    {issues() ? <CdeIssuesPanel issues={state().issues} navigate={navigate} /> : null}
    {dialog() && !frozen()
      ? <DesignerDialogs active={dialog()!.kind} ports={dialog()!.ports} onClose={() => dialog.set(null)} /> : null}
  </View>;
}
