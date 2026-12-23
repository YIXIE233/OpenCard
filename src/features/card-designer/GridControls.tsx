import { computed, View } from 'nsh';
import type { ContextMenuEvent, InputRef } from 'nsh';
import { OcSelect } from '../../components/standard/OcSelect';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcColorPicker } from '../../components/standard/OcColorPicker';
import { t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { sameCell } from './gridModel';
import type { CellAddress, CellProjection, ColumnSlot, GridField, GridLease, GridPorts } from './gridModel';

export interface CellActions {
  select(cell: CellAddress): void;
  menu?(e: ContextMenuEvent, cell: CellAddress, edit: () => void, resettable: boolean): void;
  edit(cell: CellAddress, field: GridField, label: string, value: CellProjection): void;
  reset(cell: CellAddress): void;
}

interface GridCellProps {
  field: GridField;
  slot: ColumnSlot;
  ports: GridPorts;
  readonly?: boolean;
  actions: CellActions;
  selected: CellAddress | null;
  highlighted: CellAddress | null;
  active: GridLease | null;
  draft: string;
}

export function GridCell(props: GridCellProps) {
  const theme = useOcTheme();
  const address = computed<CellAddress>(() => ({
    cardId: props.slot.column.cardId, blockId: props.field.blockId, fieldKey: props.field.fieldKey,
  }));
  const id = () => {
    const a = address();
    return a.cardId + ':' + a.blockId + ':' + a.fieldKey;
  };
  const data = computed(() => props.ports.readCell(address()));
  const disabled = () => !!props.readonly || !!data().readonly;
  const resettable = () => !disabled() && (data().resettable ?? ['overridden', 'cleared'].includes(data().origin));
  const highlighted = () => sameCell(props.highlighted, address());
  const selected = () => sameCell(props.selected, address());
  const active = () => sameCell(props.active?.cell ?? null, address());
  const tone = () => disabled() ? 'disabled' : data().origin === 'inherited' ? 'muted'
    : data().origin === 'cleared' ? 'warning' : data().origin === 'overridden' ? 'accent' : 'default';
  const value = () => active() ? props.draft : data().preview ?? data().value;
  const label = () => {
    if (props.field.control === 'boolean') return data().value === 'true' ? '☑' : '☐';
    if (props.field.control === 'richText') return '¶  ' + value();
    return value() || (data().origin === 'cleared' ? '∅' : '—');
  };
  const select = () => props.actions.select(address());
  const activate = () => {
    select();
    props.actions.edit(address(), props.field, props.slot.column.label, data());
  };
  return <View testID={'grid-' + data().origin + ':' + id()} onFocusIn={select} style={{
    position: 'absolute', left: props.slot.left, width: props.slot.width, top: 0, bottom: 0,
    flexDirection: 'row', alignItems: 'center', overflow: 'hidden',
    backgroundColor: theme.color(highlighted() || selected() ? 'bg-selected'
      : data().origin === 'inherited' ? 'data-grid-bg-inherited' : 'bg-base'),
    borderRightWidth: hairline(), borderBottomWidth: hairline(), borderColor: theme.color('border-muted'),
  }}>
    <View testID={'grid-cell:' + id()} role={props.field.control === 'boolean' ? 'checkbox' : 'button'}
      accessibilityLabel={props.slot.column.label + ' · ' + props.field.label + ' · ' + data().origin}
      accessibilityState={{ selected: selected(),
        checked: props.field.control === 'boolean' ? data().value === 'true' : undefined }}
      focusable onPressDown={select} onPress={activate}
      onContextMenu={e => { select(); if (!disabled()) props.actions.menu?.(e, address(), activate, resettable()); }}
      style={{ flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.number('space-xs'), gap: 5 }}>
      {props.field.control === 'color' && /^#([a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(value())
        ? <View style={{ height: 14, width: 14, backgroundColor: value(), borderRadius: 3 }} /> : null}
      <OcText size="sm" numeric={props.field.control === 'number'} tone={tone()} truncate={!active() || !props.field.multiline}
        style={{ flex: 1 }}>{label()}</OcText>
    </View>
    {resettable() ? <OcButton testID={'grid-reset:' + id()} icon="mdiUndoVariant" size="sm"
      accessibilityLabel={t(data().origin === 'blueprint' ? 'cardDesigner.dataTable.resetBlueprintValue'
        : 'cardDesigner.dataTable.resetOverride')} onPress={() => props.actions.reset(address())} /> : null}
    {highlighted() || selected() ? <View testID={(highlighted() ? 'grid-reveal:' : 'grid-selected:') + id()}
      style={{ pointerEvents: 'none', position: 'absolute', left: 0, top: 0, right: -hairline(), bottom: -hairline(),
        borderWidth: 2, borderColor: theme.color('fg-accent') }} /> : null}
  </View>;
}

interface GridEditBarProps {
  lease: GridLease;
  draft: string;
  onDraft(value: string): void;
  finish(lease: GridLease, cancel?: boolean): void;
}

// The one real input lives outside recycled List rows. Scrolling either axis cannot
// unmount an IME composition or redirect a late blur/submit into a new address.
export function GridEditBar(props: GridEditBarProps) {
  const lease = props.lease;
  const accept = () => props.finish(lease);
  const cancel = () => props.finish(lease, true);
  const focus = (ref: InputRef | null) => {
    if (!ref) return;
    ref.focus();
    if (lease.characterOffset === undefined) return ref.selectAll();
    const offset = Array.from(lease.initial).slice(0, Math.max(0, lease.characterOffset)).join('').length;
    ref.setSelection(offset, offset);
  };
  return <View testID="grid-editor" style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 4 }}>
    <OcText size="sm" truncate tone="accent" style={{ maxWidth: 156 }}>{lease.label}</OcText>
    {lease.options?.length
      ? <OcSelect size="sm" style={{ flex: 1 }} options={lease.options} modelValue={props.draft}
          onCommit={v => { props.onDraft(v); accept(); }} />
      : lease.control === 'color'
      ? <OcColorPicker testID="grid-color" style={{ flex: 1 }} variant="field" value={lease.initial}
          onPreview={props.onDraft} onCancel={cancel} onCommit={v => { props.onDraft(v); accept(); }} />
      : <OcFieldInput testID="grid-input" ref={focus} size="sm" value={props.draft} multiline={lease.multiline}
          style={{ flex: 1, height: lease.multiline ? 62 : 28 }} onChange={props.onDraft}
          onKeyDown={e => { if (e.key === 'Escape') cancel(); }}
          onSubmit={() => { if (!lease.multiline) accept(); }} />}
    <OcButton size="sm" testID="grid-commit" label="✓" variant="soft" onPress={accept} />
    <OcButton size="sm" testID="grid-cancel" label="×" onPress={cancel} />
  </View>;
}
