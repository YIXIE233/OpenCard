import { cleanup, keymap, signal, View } from 'nsh';
import type { InputRef, PressEvent, ViewProps, ViewRef } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcIcon } from '../base/OcIcon';
import { OcSkeleton } from '../base/OcSkeleton';
import { OcText } from '../base/OcText';
import { OcVisual } from '../base/OcVisual';
import type { OcNodeVisual } from './ocNode';
import { formatChildCount, isNodeTailAction, normalizeNodeTail } from './ocNode';
import type { OcNodeActionVisibility, OcNodeTailPart, OcTreeEntry } from './ocNode';
import { OcNodeTail } from './OcNodeTail';
import { OcRow } from './OcRow';
import { OcTreeDragPreview } from './OcTreeDragPreview';
import type { OcTreeDragPreviewState } from './OcTreeDragPreview';
import type { OcTreeKeyModifiers } from './ocTreeKeys';

export interface OcTreeRowDragVisual {
  source: boolean; before: boolean; inside: boolean; after: boolean;
}
export interface OcTreeRowProps extends OcViewProps {
  entry: OcTreeEntry;
  rowRole: 'treeitem' | 'menuitem' | 'option';
  selected: boolean;
  expandable: boolean;
  expanded: boolean;
  childCount: number;
  renaming: boolean;
  renameDraft: string;
  tabbable: boolean;
  ariaSelected?: boolean;
  virtualized?: boolean;
  visibleCount?: number;
  tailParts?: readonly OcNodeTailPart[] | null;
  actionVisibility?: OcNodeActionVisibility;
  buttonTabindex?: number;
  dragVisual?: OcTreeRowDragVisual | null;
  dragValue?: unknown;
  preview?: () => OcTreeDragPreviewState | null;
  deniedText?: string;
  setRowRef?: (node: ViewRef | null) => void;
  onRowPress?: (e: PressEvent) => void;
  onRowAuxClick?: ViewProps['onAuxClick'];
  onRowKeyDown?: (e: { key: string; modifiers: OcTreeKeyModifiers }) => void;
  onRowContextMenu?: ViewProps['onContextMenu'];
  onRowFocus?: () => void;
  onIconPress?: (e: PressEvent) => void;
  onAction?: (actionKey: string) => void;
  onRenameChange?: (value: string) => void;
  onRenameKeyDown?: (e: { key: string }) => void;
  onRenameBlur?: () => void;
  canDropValue?: (value: unknown) => boolean;
  onDragOverRow?: ViewProps['onDragOver'];
  onDropRow?: ViewProps['onDrop'];
  onDragLeaveRow?: ViewProps['onDragLeave'];
  fileEvents?: Pick<ViewProps, 'onFileDragEnter' | 'onFileDragLeave' | 'onFileDrop'>;
}

function baseVisual(visual: OcNodeVisual) {
  return visual.type === 'image' ? { type: 'image' as const, src: visual.src, label: visual.label }
    : visual.type === 'style' ? { type: 'style' as const, style: visual.style, label: visual.label }
    : visual;
}

export function OcTreeRow(props: OcTreeRowProps) {
  const theme = useOcTheme();
  const hovered = signal(false);
  const focused = signal(false);
  const iconHovered = signal(false);
  // A pressable's default Return/Space gesture is a single click (preview).
  // Only while the row itself has focus, consume it as keyboard activation.
  let unbind: (() => void) | undefined;
  const blurRow = () => { unbind?.(); unbind = undefined; };
  cleanup(blurRow);
  const focusRow = () => {
    blurRow();
    props.onRowFocus?.();
    const activate = (key: string) => () => {
      if (!props.renaming) props.onRowKeyDown?.({ key, modifiers: { control: false, platform: false, shift: false } });
    };
    unbind = keymap.bind({ enter: activate('Enter'), space: activate(' ') }, { forFocus: true, when: 'notEditing' });
  };
  const entry = () => props.entry;
  const item = () => entry().item;
  const indent = () => entry().level * theme.number('indent-step');
  const pitch = () => theme.number('size-md') + theme.number('space-2xs');
  const showActions = () => props.actionVisibility === 'always' || hovered() || focused() || props.selected;
  const resolvedTail = (): readonly OcNodeTailPart[] => {
    const parts = props.tailParts ?? normalizeNodeTail(item().tail);
    if (showActions()) return parts;
    return parts.filter(p => !(isNodeTailAction(p) && !p.alwaysVisible));
  };
  const onRenameMounted = (node: InputRef | null) => {
    if (!node) return;
    node.focus();
    const sel = item().renameSelection;
    if (!sel) { node.selectAll(); return; }
    const len = props.renameDraft.length;
    const start = Math.max(0, Math.min(sel.start, len));
    node.setSelection(start, Math.max(start, Math.min(sel.end, len)));
  };
  const expandedIcon = () => props.expandable && props.expanded;
  const badgeStyle = () => iconHovered() || props.expanded;
  const visualStyle = (): ViewProps['style'] => {
    const v = item().visual;
    const base: Record<string, unknown> = {};
    if (v?.type === 'icon' && v.icon === 'mdiChevronRight' && expandedIcon()) base.rotate = 90;
    if (v?.type === 'image') {
      base.width = theme.number('icon-size-md'); base.height = theme.number('icon-size-md');
      base.objectFit = 'contain';
    }
    return base as ViewProps['style'];
  };
  const leading = <View style={{
    position: 'relative', width: theme.number('icon-size-md'), height: theme.number('icon-size-md'),
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
    cursor: props.expandable ? 'pointer' : 'auto',
  }} onPress={props.onIconPress}
    onMouseEnter={() => iconHovered.set(true)} onMouseLeave={() => iconHovered.set(false)}>
    {item().badge ? <View style={{ width: 18, height: 18, borderRadius: 4, alignItems: 'center', justifyContent: 'center',
      backgroundColor: theme.color(`icon-${item().badge!.tone}`, 0.14) }}>
      <OcText size="xs" mono bold color={theme.color(`icon-${item().badge!.tone}`)}>{item().badge!.text}</OcText>
    </View> : item().visual
      ? <OcVisual visual={baseVisual(item().visual!)} label={item().label} size="md" style={visualStyle()} />
      : <OcIcon name="mdiCircleMedium" size="md" style={expandedIcon() ? { rotate: 45 } : undefined} />}
  </View>;
  const count = () => props.expandable && props.childCount > 0 ? <View style={{ pointerEvents: 'none',
      flexShrink: 0, minWidth: theme.number('size-sm'),
      height: theme.number('size-sm'), alignItems: 'center', justifyContent: 'center',
      paddingHorizontal: theme.number('space-2xs'), borderRadius: theme.number('radius-pill'),
      borderWidth: hairline(),
      borderColor: theme.color(badgeStyle() ? 'border-accent' : 'border-default'),
      backgroundColor: badgeStyle() ? theme.color('bg-raised') : 'transparent',
    }}><OcText size="xs" tone={badgeStyle() ? 'accent' : 'muted'}>{formatChildCount(props.childCount)}</OcText></View> : null;
  const title = () => props.renaming
    ? <OcFieldInput testID="tree-rename" ref={onRenameMounted} value={props.renameDraft} fullWidth
        onChange={v => props.onRenameChange?.(v)} onSubmit={() => props.onRenameKeyDown?.({ key: 'Enter' })}
        onKeyPress={e => { if (e.key === 'Escape') props.onRenameKeyDown?.(e); }}
        onBlur={() => props.onRenameBlur?.()}
        style={{ height: theme.number('size-md') - theme.number('space-2xs') }} />
    : item().loading ? <OcSkeleton width="sm" height="sm" />
      : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 }}>
        <OcText truncate tone={item().tone} style={{ fontFamily: item().labelFont, minWidth: 0, flexShrink: 1 }}>
          {item().label}</OcText>
        {count()}
      </View>;
  const drag = () => props.dragVisual ?? null;
  const lineLeft = () => theme.number('space-sm') + indent();
  return <View testID={props.testID ?? `tree-row:${entry().key}`}
    accessibilityLabel={props.accessibilityLabel}
    style={[{
      position: 'relative', flexShrink: 0, paddingBottom: theme.number('space-2xs'),
      opacity: drag()?.source ? 0.45 : 1,
    }, props.style]}
    dragValue={props.dragValue}
    dragPreview={props.preview ? <OcTreeDragPreview mode="chip" preview={props.preview()} deniedText={props.deniedText} /> : undefined}
    {...props.fileEvents} canDrop={props.canDropValue} onDragOver={props.onDragOverRow} onDrop={props.onDropRow}
    onDragLeave={props.onDragLeaveRow} onContextMenu={props.onRowContextMenu} onAuxClick={props.onRowAuxClick}
    onMouseEnter={() => hovered.set(true)} onMouseLeave={() => hovered.set(false)}
    onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}>
    {entry().guideRows > 0 ? <View style={{ pointerEvents: 'none',
      position: 'absolute', zIndex: 1, top: theme.number('size-md') * 0.5 + 7,
      left: theme.number('space-sm') + indent() + 7, width: hairline(),
      height: entry().guideRows * pitch() - 7, backgroundColor: theme.color('border-muted'),
    }} /> : null}
    {entry().parentKey !== null ? <View style={{ pointerEvents: 'none',
      position: 'absolute', zIndex: 1, top: theme.number('size-md') * 0.5,
      left: theme.number('space-sm') + indent() - 5, width: 5, height: hairline(),
      backgroundColor: theme.color('border-muted'),
    }} /> : null}
    {drag()?.before ? <View style={{ pointerEvents: 'none',
      position: 'absolute', zIndex: 2, left: lineLeft(), right: 0, top: 0, height: 2,
      backgroundColor: theme.color('border-accent'),
    }} /> : null}
    <OcRow ref={props.setRowRef} role={props.rowRole} focusable={props.tabbable}
      selected={props.selected} disabled={item().disabled}
      tooltip={item().disabled && item().disabledReason ? <OcText size="sm">{item().disabledReason}</OcText> : undefined}
      accessibilityState={{
        selected: props.ariaSelected === false ? undefined : props.selected,
        disabled: item().disabled || undefined, busy: item().loading || undefined,
        expanded: props.expandable ? props.expanded : undefined,
      }}
      onPress={props.onRowPress} onKeyDown={props.renaming ? undefined : props.onRowKeyDown}
      captureKeys={props.renaming ? undefined : ['up', 'down', 'home', 'end', 'left', 'right', 'f2', 'shift+f10', 'enter', 'space']}
      onFocus={focusRow} onBlur={blurRow}
      style={[{ paddingLeft: theme.number('space-sm') + indent() },
        drag()?.inside ? { backgroundColor: theme.color('bg-accent-subtle') } : undefined]}
      leading={leading} title={title()}
      append={item().tail ? <OcNodeTail tail={resolvedTail()} actionVisibility="always"
        buttonTabindex={props.buttonTabindex} onAction={p => props.onAction?.(p.key)} /> : undefined} />
    {drag()?.after ? <View style={{ pointerEvents: 'none',
      position: 'absolute', zIndex: 2, left: lineLeft(), right: 0, bottom: 0, height: 2,
      backgroundColor: theme.color('border-accent'),
    }} /> : null}
  </View>;
}
