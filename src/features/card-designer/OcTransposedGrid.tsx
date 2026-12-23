import { batch, cleanup, computed, createAnimatedValue, effect, List, pixelRatio, Scroll, signal, View } from 'nsh';
import type { ListRef, ScrollRef, Point } from 'nsh';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcContextMenu, useOcContextMenu } from '../../components/standard/OcContextMenu';
import { columnMenu, rowMenu } from './gridMenus';
import type { GridColumn, GridColumnOperation } from './gridModel';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcResizeHandle } from '../../components/standard/OcResizeHandle';
import {
  columnMetrics, FIELD_WIDTH, HEADER_HEIGHT, nearestOffset, REVEAL_MS, rowHeight, rowKey, rowMetrics, sameCell,
  TAIL_WIDTH, visibleColumns,
} from './gridModel';
import type { CellAddress, GridApi, GridField, GridIntent, GridLease, GridPorts, GridRow } from './gridModel';
import { GridCell, GridEditBar } from './GridControls';
import type { CellActions } from './GridControls';

export interface OcTransposedGridProps {
  fieldMenuMode?: 'category' | 'expanded';
  ports: GridPorts;
  readonly?: boolean;
  registerApi?: (api: GridApi | null) => void;
}

export function OcTransposedGrid(props: OcTransposedGridProps) {
  const theme = useOcTheme();
  const x = createAnimatedValue(0);
  const y = createAnimatedValue(0);
  const offset = signal(0);
  const width = signal(640);
  const height = signal(240);
  const customWidths = signal<Record<string, number>>({});
  const menu = useOcContextMenu(), rename = signal<GridColumn | null>(null);
  const lease = signal<GridLease | null>(null);
  const draft = signal('');
  let modified = false;
  const highlighted = signal<CellAddress | null>(null);
  let clearHighlight: ReturnType<typeof setTimeout> | undefined;
  let horizontal: ScrollRef | undefined;
  let vertical: ListRef | undefined;
  let top = 0;

  const columns = computed(() => columnMetrics(props.ports.columns().map(column => ({
    ...column, width: customWidths()[column.cardId] ?? column.width ?? 260,
  })), pixelRatio() || 1));
  const contentWidth = () => Math.max(width(), columns().tail + TAIL_WIDTH);
  const visible = computed(() => visibleColumns(columns(), offset(), width()));
  const expanded = computed(() => lease()?.multiline ? lease()?.cell : undefined);
  const rows = computed(() => props.ports.rows());
  const metrics = computed(() => rowMetrics(rows(), expanded()));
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
  const actions: CellActions = {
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
      if (props.readonly || data.readonly) return;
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
      const data = props.ports.readCell(cell);
      if (!props.readonly && !data.readonly && (field.control === 'string' || field.control === 'number')) {
        begin(cell, field, columns().slots[j].column.label, data.value, characterOffset);
      } else finish();
      const left = nearestOffset(columns().edges, j, offset(), Math.max(0, width() - FIELD_WIDTH));
      offset.set(left);
      horizontal?.scrollTo({ x: left, y: 0, animated: false });
      const nextTop = nearestOffset(metrics().edges, i, top, height() - HEADER_HEIGHT);
      // List resolves an unmeasured heterogeneous row by index, not an estimated pixel target.
      if (nextTop !== top || !vertical) {
        vertical?.scrollToIndex({ index: i, viewPosition: nextTop < top ? 0 : 0.5, animated: false });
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
  const configure = (row: GridRow, anchor: Point) => {
    if (!props.ports.configureRow || props.readonly) return;
    finish();
    menu.triggerAt(anchor, () => rowMenu(row, props.ports.rowChoices?.(row) ?? [], props.fieldMenuMode),
      key => { if (!props.readonly) props.ports.configureRow?.(row, key.replace(/^choice:/, '')); });
  };
  const headerMenu = (column: GridColumn, anchor: Point) => {
    if (props.readonly || !props.ports.columnAction) return;
    finish();
    menu.triggerAt(anchor, () => columnMenu(column), key => {
      if (props.readonly) return;
      if (key === 'rename') rename.set(column);
      else props.ports.columnAction?.(column, key as GridColumnOperation);
    });
  };
  const frozen = (row?: GridRow) => {
    const field = row?.kind === 'field-row';
    const bg = row?.kind === 'face-header' ? 'bg-active' : field ? 'bg-surface' : 'bg-raised';
    // Cover even translucent user themes with an opaque backing. Last-painted, consumes presses.
    return <View testID={row ? 'grid-frozen:' + rowKey(row) : 'grid-corner'} onPress={() => finish()}
      onContextMenu={e => { if (row) configure(row, e.pagePosition); }}
      style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: FIELD_WIDTH, zIndex: 2,
        transform: [{ translateX: x }], backgroundColor: theme.staticColor('bg-base').slice(0, 7) }}>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: field ? 24 : 10, paddingRight: 6,
        borderWidth: hairline(), borderColor: theme.color('border-default'), backgroundColor: theme.color(bg) }}>
        <OcText truncate bold={!field} size="sm" tone={field ? 'muted' : 'default'} style={{ flex: 1 }}>
          {row?.label ?? t('cardDesigner.dataTable.fieldColumn')}
        </OcText>
        {row && !field && props.ports.configureRow && !props.readonly &&
          <View testID={'grid-configure:' + rowKey(row)} focusable role="button" onPress={e => configure(row, e.pagePosition)}
            accessibilityLabel={t('cardDesigner.dataTable.' + (row.kind === 'face-header' ? 'addBlock' : 'editBlockFields'))}
            style={{ width: 26, height: 24, alignItems: 'center', justifyContent: 'center' }}>
            <OcText bold>+</OcText>
          </View>}
      </View>
    </View>;
  };

  const rowView = (row: () => GridRow) => {
    const fields = () => {
      const item = row();
      return item.kind === 'field-row' ? [item] : [];
    };
    return <View testID={'grid-row:' + rowKey(row())} style={{
      width: contentWidth(), height: rowHeight(row(), expanded()), position: 'relative',
      backgroundColor: theme.color(row().kind === 'face-header' ? 'bg-active' : 'bg-raised'),
    }}>
      <Each of={fields()} key={rowKey}>{field =>
        <Each of={visible()} key={slot => slot.column.cardId}>{slot =>
          <GridCell field={field()} slot={slot()} ports={props.ports} actions={actions} readonly={props.readonly}
            highlighted={highlighted()} active={lease()} draft={draft()} />
        }</Each>
      }</Each>
      {frozen(row())}
    </View>;
  };

  return <View testID="transposed-grid" style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
    <Each of={lease() ? [lease()!] : []}>{entry =>
      <View style={{ height: entry().multiline ? 70 : 36, backgroundColor: theme.color('bg-surface') }}>
        <GridEditBar lease={entry()} draft={draft()} finish={finish}
          onDraft={value => { if (entry() === lease()) { modified = true; draft.set(value); } }} />
      </View>
    }</Each>
    <Scroll testID="grid-x" horizontal scrollValue={x} ref={node => { horizontal = node; }}
      onScroll={event => offset.set(event.offset.x)} style={{ flex: 1 }}
      onLayout={e => { width.set(e.bounds.size.width); height.set(e.bounds.size.height); }}>
      <View style={{ width: contentWidth(), height: height() }}>
        <View style={{ height: HEADER_HEIGHT, width: contentWidth(), backgroundColor: theme.color('bg-raised') }}>
          <Each of={visible()} key={slot => slot.column.cardId}>{slot =>
            <View testID={'grid-column:' + slot().column.cardId} role="button" focusable
              onContextMenu={e => headerMenu(slot().column, e.pagePosition)}
              onPress={() => run({ type: 'select', cardId: slot().column.cardId })}
              style={{ position: 'absolute', left: slot().left, width: slot().width, height: HEADER_HEIGHT,
                paddingHorizontal: 8, justifyContent: 'center', borderWidth: hairline(), borderColor: theme.color('border-default') }}>
              {rename()?.cardId === slot().column.cardId
                ? <OcFieldInput size="sm" testID="grid-rename" ref={ref => { ref?.focus(); ref?.selectAll(); }}
                    value={slot().column.label} onKeyDown={e => { if (e.key === 'Escape') rename.set(null); }}
                    onBlur={() => rename.set(null)} onSubmit={e => {
                      if (e.text.trim() && !props.readonly) props.ports.columnAction?.(slot().column, 'rename', e.text.trim());
                      rename.set(null);
                    }} />
                : <OcText truncate bold size="sm" tone={slot().column.excludeFromExport ? 'muted' : 'default'}>
                    {slot().column.label}</OcText>}
              <OcResizeHandle testID={'grid-column-resize:' + slot().column.cardId}
                label={t('cardDesigner.dataTable.resizeColumn', { title: slot().column.label })}
                orientation="vertical" appearance="invisible" minimum={120} maximum={640}
                value={slot().width} unitsPerPixel={1} disabled={props.readonly}
                onUpdateValue={value => customWidths.update(current => ({
                  ...current, [slot().column.cardId]: Math.round(value),
                }))}
                style={{ position: 'absolute', right: -4, top: 0, bottom: 0, zIndex: 1, width: 8 }} />
            </View>
          }</Each>
          <OcButton testID="grid-add" label="+" disabled={props.readonly} accessibilityLabel={t('cardDesigner.dataTable.addInstance')}
            style={{ position: 'absolute', left: columns().tail, width: TAIL_WIDTH, height: HEADER_HEIGHT }}
            onPress={() => run({ type: 'addInstance' })} />
          {frozen()}
        </View>
        <List testID="grid-y" scrollValue={y} ref={node => { vertical = node; }} onScroll={e => { top = e.offset.y; }}
          each={rows()} keyExtractor={rowKey} estimatedItemSize={metrics().average}
          style={{ width: contentWidth(), height: Math.max(0, height() - HEADER_HEIGHT) }}>
          {item => rowView(item)}
        </List>
      </View>
    </Scroll>
    <OcContextMenu menu={menu} />
  </View>;
}
