import { batch, cleanup, computed, effect, signal, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcTreeApi } from '../../components/standard/OcTree';
import { CdeHeaderBar } from './CdeHeaderBar';
import { CdeLeftLayersPanel } from './CdeLeftLayersPanel';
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

export function CardDesignEditor(props: CardDesignEditorProps) {
  const theme = useOcTheme();
  const state = computed(() => props.ports.read());
  const frozen = () => !!state().comparison || !!state().readonly;
  const tableOpen = signal(false);
  const table = () => tableOpen() && !state().comparison;
  const issues = signal(false);
  const available = signal(600);
  const dialog = signal<{ kind: DesignerDialogKind; ports: DesignerDialogPorts } | null>(null);
  const status = signal('');
  const statusSeq = signal(0);
  const mode = signal<DiffMode>('split');
  const divider = signal(0.5);
  const options = signal<ViewportOptions>({
    zoom: 1, fitRequest: 0, grid: false, guides: true, snapping: true, slotFrames: false, background: 'checker',
  });
  const trees: Partial<Record<'instance' | 'block', OcTreeApi>> = {};
  const Stage = props.ports.viewport;
  let generation = 0;
  let gridApi: GridApi | null = null;
  let pendingReveal: ((api: GridApi) => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flash = (message: string) => {
    if (timer !== undefined) clearTimeout(timer);
    batch(() => { status.set(message); statusSeq.update(n => n + 1); });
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
  const fit = () => change({ fitRequest: options().fitRequest + 1 });
  const flip = (face: CardFace = state().face === 'front' ? 'back' : 'front') => {
    if (state().face === face) return;
    gridApi?.finishEdit();
    send({ type: 'flip', face, durationMs: theme.duration(150) });
    flash(t('cardDesigner.viewportStatus.' + (face === 'front' ? 'switchedToFront' : 'switchedToBack')));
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
    readonly: frozen() || table(), onSelect: (ids: readonly string[]) => send({ type: 'selectBlocks', ids }),
    onStatus: flash, onZoom: zoom,
  }));
  const grid: GridPorts = {
    rows: () => props.ports.grid.rows(),
    columns: () => props.ports.grid.columns(),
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
      zoomBy: factor => zoom(options().zoom * factor), snap: () => change({ snapping: !options().snapping }),
      rename: (kind, id) => trees[kind]?.beginRename(id),
    }),
  };
  const navigate = (issue: DesignerIssue) => {
    send({ type: 'navigateIssue', id: issue.id });
    issues.set(false);
    if (issue.cell) api.revealCell(issue.cell, issue.characterOffset);
  };
  effect(() => {
    props.registerApi?.(api);
    return () => props.registerApi?.(null);
  });
  cleanup(() => {
    generation++;
    if (timer !== undefined) clearTimeout(timer);
  });

  return <View testID="card-design-editor" style={{ flex: 1, minHeight: 0, backgroundColor: theme.color('bg-base') }}>
    <CdeHeaderBar state={state()} frozen={frozen()} table={table()} issues={issues()} open={open} editText={props.editText}
      toggleTable={() => { gridApi?.finishEdit(); tableOpen.set(!table()); }}
      toggleIssues={() => issues.set(!issues())} export={() => { gridApi?.finishEdit(); send({ type: 'export' }); }} />
    <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
      <CdeLeftLayersPanel state={state()} frozen={frozen()} send={send} open={open} flip={flip}
        registerTree={(kind, tree) => { trees[kind] = tree; }} />
      <View style={{ flex: 1, minWidth: 0 }} onLayout={e => available.set(e.bounds.size.height)}>
        <View testID="cde-stage" focusable style={{ flex: 1, overflow: 'hidden' }}
          onKeyDown={e => api.shortcut('canvas', e.key, e.modifiers.control || e.modifiers.platform, e.modifiers.shift)}>
          {state().comparison
            ? <CdeDiffOverlay stage={Stage} viewport={viewport()} revisions={state().comparison!} mode={mode()}
                divider={divider()} setDivider={setDivider} toggle={toggleDiff} />
            : <Stage {...viewport()} revision={state().rev} side="current" />}
          <CdeToolbar options={options()} change={change} zoom={zoom} fit={fit} flip={() => flip()}
            status={status()} statusSeq={statusSeq()} />
        </View>
        {table() ? <CdeBottomTableDrawer available={available()} ports={grid} registerApi={registerGrid} readonly={frozen()} /> : null}
      </View>
      <CdeRightInspectorPanel inspector={props.ports.inspector()} comparison={state().comparison} open={open} frozen={frozen()} />
    </View>
    {issues() ? <CdeIssuesPanel issues={state().issues} navigate={navigate} /> : null}
    {dialog() && !frozen()
      ? <DesignerDialogs active={dialog()!.kind} ports={dialog()!.ports} onClose={() => dialog.set(null)} /> : null}
  </View>;
}
