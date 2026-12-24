import { batch, cleanup, computed, createAnimatedValue, effect, List, pixelRatio, Scroll, signal, View } from 'nsh';
import type { ListRef, ScrollRef, Point } from 'nsh';
import { Scrollbar } from 'nsh/base';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcActionBar } from '../../components/standard/OcActionBar';
import { OcContextMenu, useOcContextMenu } from '../../components/standard/OcContextMenu';
import { columnCommands, rowMenu } from './gridMenus';
import { layerVisuals } from './layerModel';
import type { CardFace, GridColumn, GridRowSizes } from './gridModel';
import { OcButton } from '../../components/base/OcButton';
import { OcIcon } from '../../components/base/OcIcon';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcResizeHandle } from '../../components/standard/OcResizeHandle';
import {
  BLUEPRINT_CARD_ID, columnMetrics, gridViewport, nearestOffset, REVEAL_MS, rowHeight, rowKey, rowMetrics, sameCell, visibleColumns,
} from './gridModel';
import type { CellAddress, GridApi, GridField, GridIntent, GridLease, GridPorts, GridRow } from './gridModel';
import { GridCell, GridEditBar } from './GridControls';
import type { CellActions } from './GridControls';

export interface OcTransposedGridProps {
  fieldMenuMode?: 'category' | 'expanded';
  rowSizes?: GridRowSizes;
  onCellSelect?: (cardId: string, face?: CardFace) => void;
  ports: GridPorts;
  readonly?: boolean;
  registerApi?: (api: GridApi | null) => void;
}

export function OcTransposedGrid(props: OcTransposedGridProps) {
  const theme = useOcTheme();
  const x = createAnimatedValue(0);
  const offset = signal(0);
  const size = signal({ width: 640, height: 240 });
  const fieldWidth = signal(theme.number('data-grid-key-column-width'));
  const headerHeight = () => theme.number('table-row-height');
  const tailWidth = () => theme.number('data-grid-tail-column-width');
  const spacing = () => theme.number('space-xs');
  const customWidths = signal<Record<string, number>>({});
  const menu = useOcContextMenu(), rename = signal<GridColumn | null>(null);
  const renameDraft = signal('');
  const lease = signal<GridLease | null>(null);
  const draft = signal('');
  let modified = false;
  const selected = signal<CellAddress | null>(null);
  const highlighted = signal<CellAddress | null>(null);
  let clearHighlight: ReturnType<typeof setTimeout> | undefined;
  const horizontal = signal<ScrollRef | undefined>(undefined);
  const vertical = signal<ListRef | undefined>(undefined);
  let top = 0;

  const columns = computed(() => columnMetrics(props.ports.columns().map(column => ({
    ...column, width: customWidths()[column.cardId] ?? column.width ?? theme.number('data-grid-column-width'),
  })), pixelRatio() || 1, fieldWidth()));
  const contentWidth = () => columns().tail + tailWidth();
  const expanded = computed(() => lease()?.multiline ? lease()?.cell : undefined);
  const rows = computed(() => props.ports.rows());
  const metrics = computed(() => rowMetrics(rows(), expanded(), props.rowSizes));
  const editorHeight = () => lease()?.multiline ? 70 : lease() ? 36 : 0;
  const viewport = computed(() => gridViewport(size().width, size().height - editorHeight(), contentWidth(),
    headerHeight() + metrics().edges[rows().length], theme.number('scrollbar-size')));
  const visible = computed(() => visibleColumns(columns(), offset(), viewport().width));
  const listHeight = () => Math.max(0, viewport().height - headerHeight());
  const dispatch = (intent: GridIntent) => {
    if (!props.readonly || intent.type === 'select' || intent.type === 'exportWorkbook') props.ports.dispatch(intent);
  };
  const finish = (old = lease(), cancel = false) => {
    if (!old || old !== lease()) return;
    const value = draft();
    lease.set(null);
    if (cancel || !modified || props.readonly) return;
    if (!columns().index.has(old.cell.cardId) || metrics().indexOf(old.cell) === undefined) return;
    const projection = props.ports.readCell(old.cell);
    if (projection.readonly || (value === old.initial && projection.origin !== 'inherited')) return;
    dispatch({ type: 'write', cell: old.cell, value });
  };
  const begin = (cell: CellAddress, field: GridField, label: string, initial: string, characterOffset?: number) => {
    finish();
    modified = false;
    batch(() => {
      draft.set(initial);
      lease.set({ cell, control: field.control, label: label + ' · ' + field.label,
        initial, multiline: !!field.multiline, characterOffset, options: field.options });
    });
  };
  const select = (cell: CellAddress) => {
    if (sameCell(selected(), cell)) return;
    // Focus and pointer-down update the preview. Keep the edit bar in place until activation.
    selected.set(cell);
    props.onCellSelect?.(cell.cardId, metrics().faceOf(cell));
  };
  const actions: CellActions = {
    select,
    menu(event, cell, edit, resettable) {
      menu.trigger(event, () => [
        { key: 'edit', title: t('propertyEditor.richText.editSelected') },
        { key: 'reset', title: t('cardDesigner.dataTable.resetOverride'), disabled: !resettable },
        ...(props.ports.clearCell ? [{ key: 'clear', title: t('cardDesigner.customBlock.clearAll') }] : []),
      ], key => {
        if (props.readonly) return;
        if (key === 'edit') edit();
        else if (key === 'reset') actions.reset(cell);
        else if (key === 'clear') { finish(); props.ports.clearCell?.(cell); }
      });
    },
    edit(cell, field, label, data) {
      if (props.readonly || data.readonly) return finish();
      if (sameCell(lease()?.cell ?? null, cell)) return;
      if (field.control === 'resource' && props.ports.pickResource) {
        finish();
        props.ports.pickResource(cell);
      } else if (field.control === 'richText' || field.control === 'boolean') {
        finish();
        dispatch(field.control === 'richText' ? { type: 'richText', cell }
          : { type: 'write', cell, value: data.value === 'true' ? 'false' : 'true' });
      } else begin(cell, field, label, data.value);
    },
    reset(cell) {
      finish(lease(), sameCell(lease()?.cell ?? null, cell));
      select(cell);
      dispatch({ type: 'reset', cell });
    },
  };

  const api: GridApi = {
    finishEdit: () => finish(),
    revealCell(cardId, blockId, fieldKey, characterOffset) {
      const cell = { cardId, blockId, fieldKey };
      const j = columns().index.get(cardId);
      const i = metrics().indexOf(cell);
      if (j === undefined || i === undefined) return false;
      const field = rows()[i];
      if (field.kind !== 'field-row') return false;
      if (!sameCell(lease()?.cell ?? null, cell)) finish();
      select(cell);
      const data = props.ports.readCell(cell);
      if (!props.readonly && !data.readonly && (field.control === 'string' || field.control === 'number')) {
        // Revealing a live editor must not commit it and then restore its old projection.
        if (!sameCell(lease()?.cell ?? null, cell)) begin(cell, field, columns().slots[j].column.label, data.value, characterOffset);
      } else finish();
      const left = nearestOffset(columns().edges, j, offset(), Math.max(0, viewport().width - fieldWidth()));
      offset.set(left);
      horizontal()?.scrollTo({ x: left, y: 0, animated: false });
      const nextTop = nearestOffset(metrics().edges, i, top, listHeight());
      // List resolves an unmeasured heterogeneous row by index, not an estimated pixel target.
      if (nextTop !== top) {
        vertical()?.scrollToIndex({ index: i, viewPosition: nextTop < top ? 0 : 1, animated: false });
      }
      highlighted.set(cell);
      if (clearHighlight !== undefined) clearTimeout(clearHighlight);
      clearHighlight = setTimeout(() => highlighted.set(null), REVEAL_MS);
      return true;
    },
  };
  effect(() => {
    props.registerApi?.(api);
    return () => props.registerApi?.(null);
  });
  effect(() => {
    const active = lease();
    if (!active) return;
    if (props.readonly || !columns().index.has(active.cell.cardId) || metrics().indexOf(active.cell) === undefined
      || props.ports.readCell(active.cell).readonly) queueMicrotask(() => finish(active, true));
  });
  cleanup(() => {
    if (clearHighlight !== undefined) clearTimeout(clearHighlight);
  });

  const run = (intent: GridIntent) => { finish(); dispatch(intent); };
  const configureRow = (row: GridRow, key: string) => {
    if (props.readonly) return;
    finish();
    props.ports.configureRow?.(row, key.replace(/^choice:/, ''));
  };
  const choices = (row: GridRow) => props.ports.rowChoices?.(row) ?? [];
  const configure = (row: GridRow, anchor: Point, addOnly = false) => {
    if (!props.ports.configureRow || props.readonly) return;
    finish();
    const items = rowMenu(row, choices(row), props.fieldMenuMode);
    menu.triggerAt(anchor, () => addOnly ? items.filter(item => item.key !== 'remove') : items, key => configureRow(row, key));
  };
  const columnAction = (column: GridColumn, key: string) => {
    if (props.readonly || !props.ports.columnAction) return;
    finish();
    if (key === 'rename') {
      renameDraft.set(column.renameValue ?? column.label);
      rename.set(column);
    } else if (key === 'duplicate' || key === 'delete' || key === 'exclude') props.ports.columnAction(column, key);
  };
  const commitRename = (value: string) => {
    const column = rename();
    const name = value.trim();
    if (!column || !name) return;
    rename.set(null);
    if (!props.readonly && name !== (column.renameValue ?? column.label)) props.ports.columnAction?.(column, 'rename', name);
  };
  const headerMenu = (column: GridColumn, anchor: Point) => {
    if (props.readonly || !props.ports.columnAction) return;
    finish();
    menu.triggerAt(anchor, () => columnCommands(column), key => columnAction(column, key));
  };
  const resizeHandle = (column?: GridColumn) => <OcResizeHandle
    testID={column ? 'grid-column-resize:' + column.cardId : 'grid-field-resize'}
    label={t('cardDesigner.dataTable.resizeColumn', { title: column?.label ?? t('cardDesigner.dataTable.fieldColumn') })}
    orientation="vertical" appearance="invisible" minimum={theme.number('data-grid-column-min-width')}
    maximum={theme.number('data-grid-column-max-width')} step={theme.number('data-grid-column-resize-step')}
    value={column ? customWidths()[column.cardId] ?? column.width ?? theme.number('data-grid-column-width') : fieldWidth()}
    onUpdateValue={value => {
      if (!column) fieldWidth.set(Math.round(value));
      else customWidths.update(current => ({ ...current, [column.cardId]: Math.round(value) }));
    }}
    style={{ position: 'absolute', right: -4, top: 0, bottom: 0, zIndex: 1, width: 8 }} />;
  const rowColor = (row?: GridRow) => !row ? 'bg-raised' : row.kind === 'face-header' ? 'bg-surface'
    : row.kind === 'block-header' ? 'bg-block' : 'bg-base';
  const borders = () => ({ borderBottomWidth: hairline(), borderRightWidth: hairline(), borderColor: theme.color('border-muted') });
  const frozen = (row?: GridRow) => {
    const field = row?.kind === 'field-row';
    const depth = field ? 2 : row?.kind === 'block-header' ? 1 : 0;
    const block = row?.kind === 'block-header' && row.blockType ? layerVisuals[row.blockType] : undefined;
    const hasChoices = computed(() => row?.kind !== 'face-header' || choices(row).some(item => !item.active));
    // Cover even translucent user themes with an opaque backing. Last-painted, consumes presses.
    return <View testID={row ? 'grid-frozen:' + rowKey(row) : 'grid-corner'} onPress={() => finish()}
      focusable={!!row && !!props.ports.configureRow && !props.readonly && hasChoices()}
      onContextMenu={e => { if (row) configure(row, e.pagePosition); }}
      style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: fieldWidth(), zIndex: 2,
        transform: [{ translateX: x }], backgroundColor: theme.staticColor('bg-base').slice(0, 7) }}>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing(), paddingRight: spacing(),
        paddingLeft: spacing() + theme.number('indent-step') * depth, ...borders(), backgroundColor: theme.color(rowColor(row)) }}>
        {row?.kind === 'face-header' && <OcIcon name="mdiCardsOutline" size="md" tone="muted" />}
        {row?.kind === 'block-header' &&
          <OcIcon name={block?.icon ?? 'mdiPackageVariantClosed'} size="md" tone={block?.iconTone ?? 'muted'} />}
        {field && <OcIcon name={row.icon ?? 'mdiFormatText'} size="sm" tone="muted" />}
        <OcText truncate size={field ? 'sm' : 'base'} tone={field ? 'muted' : 'default'}
          style={{ flex: 1, fontWeight: row?.kind === 'face-header' ? '600' : '700' }}>
          {row?.label ?? t('cardDesigner.dataTable.fieldColumn')}
        </OcText>
        {row && props.ports.configureRow && !props.readonly && <>
          {!field && hasChoices() &&
            <OcButton testID={'grid-configure:' + rowKey(row)} size="sm" icon="mdiPlus" onPress={e => configure(row, e.pagePosition, true)}
              accessibilityLabel={t('cardDesigner.dataTable.' + (row.kind === 'face-header' ? 'addBlock' : 'editBlockFields'))} />}
          {field && row.custom && <OcButton size="sm" icon="mdiPencilOutline" onPress={() => configureRow(row, 'edit')}
            accessibilityLabel={t('cardDesigner.dataTable.editFieldDefinition')} />}
          {row.kind !== 'face-header' && <OcButton testID={'grid-remove:' + rowKey(row)} size="sm" icon="mdiClose"
            onPress={() => configureRow(row, 'remove')}
            accessibilityLabel={t('cardDesigner.dataTable.' + (field ? 'stopEditingField' : 'stopEditingBlock'))} />}
        </>}
        {!row && resizeHandle()}
      </View>
    </View>;
  };

  const rowView = (row: () => GridRow) => {
    const fields = () => {
      const item = row();
      return item.kind === 'field-row' ? [item] : [];
    };
    return <View testID={'grid-row:' + rowKey(row())} style={{
      width: contentWidth(), height: rowHeight(row(), expanded(), props.rowSizes), position: 'relative',
      backgroundColor: theme.color(rowColor(row())),
    }}>
      {row().kind !== 'field-row' && <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, ...borders() }} />}
      <Each of={fields()} key={rowKey}>{field =>
        <Each of={visible()} key={slot => slot.column.cardId}>{slot =>
          <GridCell field={field()} slot={slot()} ports={props.ports} actions={actions} readonly={props.readonly}
            selected={selected()} highlighted={highlighted()} active={lease()} draft={draft()} />
        }</Each>
      }</Each>
      {frozen(row())}
    </View>;
  };

  const hoverBar = signal<'x' | 'y' | null>(null);
  const thumb = (axis: 'x' | 'y') => ({
    borderRadius: theme.number('radius-pill'),
    backgroundColor: theme.color(hoverBar() === axis ? 'scrollbar-thumb-hover' : 'scrollbar-thumb'),
  });
  return <View testID="transposed-grid" style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}
    onLayout={e => size.set(e.bounds.size)}>
    <Each of={lease() ? [lease()!] : []}>{entry =>
      <View style={{ height: editorHeight(), backgroundColor: theme.color('bg-surface') }}>
        <GridEditBar lease={entry()} draft={draft()} finish={finish}
          onDraft={value => { if (entry() === lease()) { modified = true; draft.set(value); } }} />
      </View>
    }</Each>
    <Scroll testID="grid-x" horizontal scrollValue={x} scrollbar={false} ref={horizontal.set}
      onScroll={event => offset.set(event.offset.x)}
      style={{ flex: 1, minHeight: 0, marginBottom: viewport().bottom, marginRight: viewport().right }}>
      <View style={{ width: contentWidth(), height: viewport().height }}>
        <View style={{ height: headerHeight(), width: contentWidth(), backgroundColor: theme.color('bg-raised') }}>
          <Each of={visible()} key={slot => slot.column.cardId}>{slot =>
            <View testID={'grid-column:' + slot().column.cardId} focusable
              onContextMenu={e => headerMenu(slot().column, e.pagePosition)}
              onPress={() => finish()}
              style={{ position: 'absolute', left: slot().left, width: slot().width, height: headerHeight(),
                paddingHorizontal: spacing(), flexDirection: 'row', gap: spacing(), alignItems: 'center', ...borders() }}>
              {rename()?.cardId === slot().column.cardId
                ? <OcFieldInput size="sm" testID="grid-rename" fullWidth ref={ref => { ref?.focus(); ref?.selectAll(); }}
                    value={renameDraft()} onChange={renameDraft.set} onKeyDown={e => { if (e.key === 'Escape') rename.set(null); }}
                    onBlur={() => commitRename(renameDraft())} onSubmit={e => commitRename(e.text)} />
                : <>
                  <OcIcon size="md" tone="muted"
                    name={slot().column.cardId === BLUEPRINT_CARD_ID ? 'mdiViewDashboard' : 'mdiViewDashboardEditOutline'} />
                  <OcText truncate style={{ flex: 1, minWidth: 0, fontWeight: '700' }}>{slot().column.label}</OcText>
                  {!props.readonly && props.ports.columnAction && <>
                    {slot().column.cardId !== BLUEPRINT_CARD_ID &&
                      <OcButton testID={'grid-export-toggle:' + slot().column.cardId} size="sm" iconOnly
                        icon={slot().column.excludeFromExport ? 'mdiEyeOffOutline' : 'mdiEyeOutline'}
                        iconTone={slot().column.excludeFromExport ? 'muted' : 'accent'}
                        accessibilityLabel={t('cardDesigner.dataTable.' + (slot().column.excludeFromExport
                          ? 'includeInstanceInExport' : 'excludeInstanceFromExport'))}
                        onPress={() => columnAction(slot().column, 'exclude')} />}
                    <OcActionBar testID={'grid-actions:' + slot().column.cardId} items={columnCommands(slot().column)}
                      onSelect={e => columnAction(slot().column, e.key)} />
                  </>}
                </>}
              {resizeHandle(slot().column)}
            </View>
          }</Each>
          <View style={{ position: 'absolute', left: columns().tail, width: tailWidth(), height: headerHeight(), ...borders(),
            alignItems: 'center', justifyContent: 'center' }}>
            {!props.readonly && <OcButton testID="grid-add" icon="mdiPlus" size="sm"
              accessibilityLabel={t('cardDesigner.dataTable.addInstance')}
              onPress={() => run({ type: 'addInstance' })} />}
          </View>
          {frozen()}
        </View>
        <List testID="grid-y" scrollbar={false} ref={vertical.set} onScroll={e => { top = e.offset.y; }}
          each={rows()} keyExtractor={rowKey} estimatedItemSize={metrics().average}
          style={{ width: contentWidth(), height: listHeight() }}>
          {item => rowView(item)}
        </List>
      </View>
    </Scroll>
    {/* Both tracks belong to the viewport, not the wide, horizontally moving List. */}
    {viewport().bottom > 0 && <Scrollbar testID="grid-scrollbar-x" scroll={horizontal()} axis="horizontal" mode="always"
      onMouseEnter={() => hoverBar.set('x')} onMouseLeave={() => hoverBar.set(null)}
      style={{ position: 'absolute', left: 0, right: viewport().right, bottom: 0, height: viewport().bottom, padding: hairline() }}
      thumbStyle={{ height: '100%', ...thumb('x') }} />}
    {viewport().right > 0 && <Scrollbar testID="grid-scrollbar-y" scroll={vertical()} axis="vertical" mode="always"
      onMouseEnter={() => hoverBar.set('y')} onMouseLeave={() => hoverBar.set(null)}
      style={{ position: 'absolute', right: 0, top: editorHeight(), bottom: viewport().bottom,
        width: viewport().right, padding: hairline() }}
      thumbStyle={{ width: '100%', ...thumb('y') }} />}
    <OcContextMenu menu={menu} overlayKey="grid-menu" />
  </View>;
}
