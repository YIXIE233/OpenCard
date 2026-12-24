import { computed, signal, View } from 'nsh';
import type { ViewRef } from 'nsh';
import { t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcIconSize } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';
import { OcActionButton } from './OcActionButton';
import { OcActionInput } from './OcActionInput';
import { OcActionMenu } from './OcActionMenu';
import type { OcRenderMenu } from './OcActionMenu';
import { OcMenubarButton } from './OcMenubarButton';
import { OcOverlayMarker } from './OcOverlayMarker';
import { actionChildren, actionContains, budgetKeep, foldActionBar, isAction, isFoldableAction } from './actionTypes';
import type {
  ActionButtonSize, ActionButtonVariant, OcActionBarItem, OcActionChangePayload,
  OcActionDefinition, OcActionSelectPayload,
} from './actionTypes';
export interface OcActionBarProps extends OcViewProps {
  items: readonly OcActionBarItem[]; orientation?: 'horizontal' | 'vertical';
  appearance?: 'icon' | 'text'; overflow?: 'fit' | 'none' | number; menubar?: boolean;
  size?: ActionButtonSize; iconSize?: OcIconSize; variant?: ActionButtonVariant;
  moreLabel?: string;
  onSelect?: (p: OcActionSelectPayload) => void;
  onChange?: (p: OcActionChangePayload) => void; onBlur?: (p: { key: string }) => void;
  renderMenu?: OcRenderMenu;
}
export function OcActionBar(props: OcActionBarProps) {
  const theme = useOcTheme();
  const openKey = signal<string | null>(null);
  const available = signal(0);
  let rootRef: ViewRef | null = null;
  const itemRefs = new Map<string, ViewRef>();
  const horizontal = () => (props.orientation ?? 'horizontal') === 'horizontal';
  const fit = () => (props.overflow ?? 'fit') === 'fit';
  // Keep the natural sizes of folded children so that expanding the parent
  // does not have to temporarily re-mount every action to measure it again.
  const sizes = computed(() => {
    const keys = props.items.map(item => {
      if (typeof item === 'string') return item;
      if (item.type === 'input') return [item.key, item.width];
      return item.type === 'divider' ? item.key : [item.key, item.title, item.icon, item.badge];
    });
    return JSON.stringify([keys, horizontal(), props.size, props.appearance, props.menubar, theme.token('text-base')]);
  });
  const measurements = computed(() => {
    sizes();
    return new Map<string, number>();
  });
  const revision = signal(0);
  const itemKey = (item: OcActionBarItem) => typeof item === 'string' ? 'text:' + item : item.key;
  const recordSize = (item: OcActionBarItem, extent: number) => {
    const key = itemKey(item);
    const measured = measurements();
    if (!extent || measured.get(key) === extent) return;
    measured.set(key, extent);
    revision.update(n => n + 1);
  };
  const keep = computed(() => {
    if (typeof props.overflow === 'number') return budgetKeep(props.items, props.overflow);
    if (!fit() || !available()) return Infinity;
    revision();
    const measured = measurements();
    const items = foldActionBar(props.items, Infinity).visible;
    if (items.some(item => !measured.has(itemKey(item)))) return Infinity;
    const gap = theme.number('space-2xs');
    const extent = (list: readonly OcActionBarItem[]) =>
      list.reduce((total, item) => total + measured.get(itemKey(item))! + gap, -gap);
    const space = available() + 0.5;
    if (extent(items) <= space) return Infinity;
    const more = theme.number(`size-${props.size ?? 'sm'}`);
    for (let n = items.filter(isFoldableAction).length - 1; n > 0; --n) {
      if (extent(foldActionBar(items, n).visible) + gap + more <= space) return n;
    }
    return 0;
  });
  const folded = computed(() => foldActionBar(props.items, keep()));
  const moreAction = (): OcActionDefinition => ({
    key: '__oc-action-bar-more__', icon: 'mdiDotsHorizontal',
    title: props.moreLabel ?? t('app.menu.moreActions'), children: folded().overflow,
  });
  const buttons = () => [...folded().visible.filter(isAction), ...(folded().overflow.length ? [moreAction()] : [])];
  const menuAction = () => {
    const k = openKey(); if (!k) return null;
    return buttons().find(a => a.key === k && !a.disabled) ?? null;
  };
  const selectMenu = (key: string) => {
    const menu = menuAction();
    props.onSelect?.({
      key,
      rootKey: menu && menu.key === '__oc-action-bar-more__'
        ? folded().overflow.find(e => actionContains(e, key))?.key : menu?.key,
    });
    openKey.set(null);
  };
  const toggleMenu = (key: string) => openKey.set(openKey() === key ? null : key);
  const hoverMenu = (key: string) => { if (openKey()) openKey.set(key); };
  const moveFocus = (key: string, e: { key: string }) => {
    const fwd = horizontal() ? 'ArrowRight' : 'ArrowDown';
    const bwd = horizontal() ? 'ArrowLeft' : 'ArrowUp';
    if (e.key !== fwd && e.key !== bwd) return;
    const choices = buttons().filter(a => !a.disabled);
    const cur = choices.findIndex(a => a.key === key);
    if (cur < 0) return;
    const next = choices[(cur + (e.key === fwd ? 1 : -1) + choices.length) % choices.length];
    itemRefs.get(next.key)?.focus();
    hoverMenu(next.key);
  };
  const buttonRef = (key: string) => (node: ViewRef | null) => {
    if (node) itemRefs.set(key, node);
    else itemRefs.delete(key);
  };
  const renderItem = (item: OcActionBarItem) => {
    if (typeof item === 'string') return <View style={{
      minWidth: Math.max(theme.number('size-sm'), theme.number('text-xs') * 6),
      minHeight: theme.number('size-sm'), alignItems: 'center', justifyContent: 'center',
    }}>
      <OcText size="xs" tone="muted" numeric>{item}</OcText></View>;
    if (item.type === 'divider') return <View style={horizontal()
      ? { width: hairline(), height: theme.number('size-sm'), backgroundColor: theme.color('border-muted') }
      : { width: theme.number('size-sm'), height: hairline(), backgroundColor: theme.color('border-muted') }} />;
    if (item.type === 'input') return <OcActionInput testID={item.testID} item={item} size={props.size ?? 'sm'}
      onChange={v => props.onChange?.({ key: item.key, value: v })} onBlur={() => props.onBlur?.({ key: item.key })} />;
    const act = item;
    const more = act.key === '__oc-action-bar-more__';
    if (props.menubar) return <OcMenubarButton action={act} size={props.size ?? 'sm'} open={openKey() === act.key}
      ref={buttonRef(act.key)} iconOnly={more} onPress={() => toggleMenu(act.key)}
      onMouseEnter={() => { if (!act.disabled) hoverMenu(act.key); }} />;
    return <OcActionButton buttonRef={buttonRef(act.key)} action={act} appearance={more ? 'icon' : props.appearance ?? 'icon'}
      size={props.size ?? 'sm'} iconSize={props.iconSize ?? 'action'}
      variant={act.active ? 'soft' : (props.variant ?? 'ghost')} active={act.active} ariaPressed={act.active}
      renderMenu={props.renderMenu} onSelect={p => props.onSelect?.(p)} />;
  };
  const menubarMenu = () => {
    const m = menuAction(); if (!m) return null;
    return props.renderMenu
      ? props.renderMenu({ actions: actionChildren(m), onSelect: selectMenu, close: () => openKey.set(null) })
      : <OcActionMenu overlayKey={m.key} actions={actionChildren(m)} onSelect={selectMenu} onClose={() => openKey.set(null)} />;
  };
  const cell = (item: OcActionBarItem) => <View style={{ flexShrink: 0 }}
    captureKeys={isAction(item) ? horizontal() ? ['left', 'right'] : ['up', 'down'] : undefined}
    onLayout={({ bounds: { size } }) => { if (fit()) recordSize(item, horizontal() ? size.width : size.height); }}
    onKeyDown={isAction(item) ? e => moveFocus(item.key, e) : undefined}>
    {renderItem(item)}
  </View>;
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel}
    ref={r => { rootRef = r; if (typeof props.ref === 'function') props.ref(r); }}
    role="toolbar"
    onLayout={({ bounds: { size } }) => available.set(horizontal() ? size.width : size.height)}
    style={[{
      display: props.items.length ? 'flex' : 'none',
      flexDirection: horizontal() ? 'row' : 'column', alignItems: 'center', justifyContent: 'flex-end',
      gap: theme.number('space-2xs'), minWidth: fit() ? 0 : undefined, minHeight: fit() ? 0 : undefined,
      flexShrink: fit() ? 1 : 0,
    }, props.style]}>
    {folded().visible.map(cell)}
    {folded().overflow.length ? cell(moreAction()) : null}
    {props.menubar && menuAction() ? <OcOverlayMarker group="menu"
      anchor={itemRefs.get(openKey()!) ?? rootRef} placement="bottom-start" open
      onClose={() => openKey.set(null)}>{menubarMenu()}</OcOverlayMarker> : null}
  </View>;
}
