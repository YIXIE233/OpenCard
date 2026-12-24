import { cleanup, keymap, platform, signal, View } from 'nsh';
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
  // A pressable turns Return/Space into a click, and Scroll can consume the arrow keys.
  // Keep the tree's keyboard actions local to the focused row, never the rename input.
  let unbind: (() => void) | undefined;
  const blurRow = () => { unbind?.(); unbind = undefined; };
  cleanup(blurRow);
  const focusRow = () => {
    blurRow();
    props.onRowFocus?.();
    const activate = (key: string) => ({ keystroke }: { keystroke: string }) => {
      const keys = keystroke.split('+');
      const modifiers = { control: keys.includes('ctrl'), platform: keys.includes('mod'), shift: keys.includes('shift') };
      if (!props.renaming) props.onRowKeyDown?.({ key, modifiers });
    };
    const enter = activate('Enter');
    const space = activate(' ');
    // The original accepts ctrlKey as well as metaKey; on macOS mod means Command only.
    const control = platform.os === 'macos' ? {
      'ctrl+enter': enter, 'ctrl+space': space, 'ctrl+shift+enter': enter, 'ctrl+shift+space': space,
    } : undefined;
    unbind = keymap.bind({
      ...control,
      enter, 'mod+enter': enter, 'shift+enter': enter, 'mod+shift+enter': enter,
      space, 'mod+space': space, 'shift+space': space, 'mod+shift+space': space,
      left: activate('ArrowLeft'), right: activate('ArrowRight'),
      up: activate('ArrowUp'), down: activate('ArrowDown'),
      home: activate('Home'), end: activate('End'),
    }, { forFocus: true, when: 'notEditing' });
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
  const badgeStyle = () => iconHovered() || props.expanded;
  const quick = () => ({
    transitionDuration: theme.duration(theme.number('duration-quick')),
    transitionTimingFunction: 'cubic-bezier(0.2, 0, 0, 1)' as const,
  });
  const visualStyle = (): ViewProps['style'] => {
    const v = item().visual;
    if (v?.type === 'image') return { width: theme.number('icon-size-md'), height: theme.number('icon-size-md'), objectFit: 'contain' };
    if (v?.type === 'style') return undefined;
    return { ...quick(), transitionProperty: 'transform',
      transform: [{ rotate: props.expandable && props.expanded ? '45deg' : '0deg' }] };
  };
  const leading = <View testID="tree-icon" style={{
    position: 'relative', zIndex: 2, width: theme.number('icon-size-md'), height: theme.number('icon-size-md'),
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
    cursor: props.expandable ? 'pointer' : 'auto',
  }} onPress={props.onIconPress}
    onMouseEnter={() => iconHovered.set(true)} onMouseLeave={() => iconHovered.set(false)}>
    {item().badge ? <View style={{ width: 18, height: 18, borderRadius: 4, alignItems: 'center', justifyContent: 'center',
      backgroundColor: theme.color(`icon-${item().badge!.tone}`, 0.14) }}>
      <OcText size="xs" mono bold color={theme.color(`icon-${item().badge!.tone}`)}>{item().badge!.text}</OcText>
    </View> : item().visual
      ? <OcVisual visual={baseVisual(item().visual!)} label={item().label} size="md" style={visualStyle()} />
      : <OcIcon name="mdiCircleMedium" size="md" style={visualStyle()} />}
    {props.expandable && props.childCount > 0 ? <View testID="tree-child-count" accessibilityElementsHidden style={{
      pointerEvents: 'none', position: 'absolute', top: -6, right: -9, zIndex: 1,
      minWidth: 11, height: 11, alignItems: 'center', justifyContent: 'center',
      paddingHorizontal: 2, borderRadius: theme.number('radius-pill'), borderWidth: hairline(),
      borderColor: theme.color(badgeStyle() ? 'border-accent' : 'border-default'),
      backgroundColor: theme.color(badgeStyle() ? 'bg-raised' : 'bg-surface'),
      ...quick(), transitionProperty: 'border-color, background-color',
    }}><OcText bold tone={badgeStyle() ? 'accent' : 'muted'} style={{
      fontSize: 7, lineHeight: 9, letterSpacing: 0, ...quick(), transitionProperty: 'color',
    }}>{formatChildCount(props.childCount)}</OcText></View> : null}
  </View>;
  const title = () => props.renaming
    ? <OcFieldInput testID="tree-rename" ref={onRenameMounted} value={props.renameDraft} fullWidth
        onChange={v => props.onRenameChange?.(v)} onSubmit={() => props.onRenameKeyDown?.({ key: 'Enter' })}
        onKeyPress={e => { if (e.key === 'Escape') props.onRenameKeyDown?.(e); }}
        onBlur={() => props.onRenameBlur?.()}
        style={{ height: theme.number('size-md') - theme.number('space-2xs') }} />
    : item().loading ? <OcSkeleton width="sm" height="sm" />
      : <OcText truncate tone={item().tone}
          style={[{ minWidth: 0, flexShrink: 1 }, item().labelFont ? { fontFamily: item().labelFont } : undefined]}>
          {item().label}</OcText>;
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
      left: theme.number('space-sm') + indent() - 5, width: 12, height: hairline(),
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
