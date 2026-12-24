import { linkedSignal, signal, View } from 'nsh';
import type { AuxClickEvent, KeyEvent, PressEvent, ScrollRef, ViewRef } from 'nsh';
import { Scroll } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcText } from '../base/OcText';
import { OcGlassSurface } from '../base/OcGlassSurface';
import { OcVisual } from '../base/OcVisual';
import type { OcVisual as OcBaseVisual } from '../base/OcVisual';
import { OcCover } from './OcCover';
import { OcNodeTail } from './OcNodeTail';
import { resolveNodeSelection } from './ocNode';
import type {
  OcNode, OcNodeActionEvent, OcNodeActionVisibility, OcNodeActivationMode,
  OcNodeCollection, OcNodeKey, OcNodeSelectionEvent, OcNodeSelectionMode,
} from './ocNode';

export interface OcAlbumProps extends OcViewProps {
  data: OcNodeCollection;
  selectedKeys?: readonly OcNodeKey[];
  selectionMode?: OcNodeSelectionMode;
  activationMode?: OcNodeActivationMode;
  actionVisibility?: OcNodeActionVisibility;
  // 'cover' (default, the original card): portrait media with a glass info bar
  // overlaid at the bottom. 'tile': square media with the info bar below it.
  layout?: 'cover' | 'tile';
  fill?: boolean;
  placeholder?: string;
  onSelectionChange?: (e: OcNodeSelectionEvent) => void;
  onNodeActivate?: (e: { key: OcNodeKey }) => void;
  onAction?: (e: OcNodeActionEvent) => void;
}

interface AlbumEntry { key: OcNodeKey; item: OcNode }

function baseVisual(visual: OcNode['visual']): OcBaseVisual | undefined {
  if (!visual) return undefined;
  return visual.type === 'image' ? { type: 'image', src: visual.src, label: visual.label }
    : visual.type === 'style' ? { type: 'style', style: visual.style, label: visual.label }
      : visual;
}

interface OcAlbumCardProps {
  entry: AlbumEntry;
  layout: 'cover' | 'tile';
  selected: boolean;
  focusable: boolean;
  selectable: boolean;
  actionVisibility: OcNodeActionVisibility;
  setRef: (node: ViewRef | null) => void;
  onPress: (e: PressEvent) => void;
  onAuxClick: (e: AuxClickEvent) => void;
  onKeyDown: (e: KeyEvent) => void;
  onFocus: () => void;
  onAction: (actionKey: string) => void;
}

function OcAlbumCard(props: OcAlbumCardProps) {
  const theme = useOcTheme();
  const hovered = signal(false);
  const focused = signal(false);
  const interactive = () => hovered() || focused();
  const item = () => props.entry.item;
  const selected = () => props.selected;
  const cardStyle = () => ({
    position: 'relative' as const, overflow: 'hidden' as const, minWidth: 0,
    borderRadius: theme.number('radius-control'), borderWidth: hairline(),
    borderColor: theme.color(selected() || focused() ? 'border-accent' : hovered() ? 'border-strong' : 'border-muted'),
    backgroundColor: theme.color('bg-block'),
    opacity: item().disabled ? theme.number('opacity-disabled') : 1,
    width: '100%' as const,
    aspectRatio: props.layout === 'tile' ? undefined : ('1 / 1.4142' as const),
    transitionProperty: 'border-color',
    transitionDuration: theme.duration(theme.number('duration-quick')),
    transitionTimingFunction: 'cubic-bezier(0.2, 0, 0, 1)' as const,
  });
  const infoStyle = () => props.layout === 'tile' ? {
    flexDirection: 'column' as const, gap: theme.number('space-2xs'),
    paddingHorizontal: theme.number('space-xs'), paddingVertical: theme.number('space-2xs'),
    backgroundColor: theme.color('bg-block'),
  } : {
    position: 'absolute' as const, left: 0, right: 0, bottom: 0,
    flexDirection: 'column' as const, gap: theme.number('space-2xs'),
    paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-2xs'),
  };
  const titleRow = <View style={{
    flexDirection: 'row', alignItems: 'center', minWidth: 0, gap: theme.number('space-2xs'),
  }}>
    {item().visual ? <OcVisual visual={baseVisual(item().visual)!} label={item().label} size="md"
      style={{ flexShrink: 0 }} /> : null}
    <OcText truncate tone={item().tone}
      style={item().labelFont ? { fontFamily: item().labelFont, minWidth: 0 } : { minWidth: 0 }}>
      {item().label}
    </OcText>
  </View>;
  const tailRow = item().tail ? <View style={{ minHeight: theme.number('size-sm'), justifyContent: 'center' }}>
    <OcNodeTail tail={item().tail!} actionVisibility={interactive() ? 'always' : props.actionVisibility}
      onAction={p => props.onAction(p.key)} />
  </View> : null;
  return <View ref={props.setRef} focusable={props.focusable} disabled={item().disabled}
    role={props.selectable ? 'option' : undefined}
    accessibilityLabel={item().label}
    accessibilityState={{ selected: props.selectable ? props.selected : undefined, disabled: item().disabled || undefined }}
    tooltip={item().disabled && item().disabledReason
      ? <OcText size="sm">{item().disabledReason}</OcText> : undefined}
    onPress={props.onPress} onAuxClick={props.onAuxClick} onKeyDown={props.onKeyDown}
    captureKeys={['left', 'right', 'up', 'down', 'space', 'enter']}
    onFocus={props.onFocus}
    onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}
    onMouseEnter={() => hovered.set(true)} onMouseLeave={() => hovered.set(false)}
    testID={`album-card:${props.entry.key}`}
    style={cardStyle()}>
    <View style={[props.layout === 'tile' ? { aspectRatio: '1 / 1', padding: theme.number('space-md') }
      : { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }, {
        overflow: 'hidden', transform: [{ scale: interactive() ? 1.05 : 1 }], transitionProperty: 'transform',
        transitionDuration: theme.duration(theme.number('duration')), transitionTimingFunction: 'cubic-bezier(0.2, 0, 0, 1)',
      }]}>
      <OcCover visual={item().cover ?? null} label={item().label} />
    </View>
    <View style={infoStyle()}>
      {props.layout === 'cover' && <OcGlassSurface radius={0}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, pointerEvents: 'none' }} />}
      {selected() && <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, pointerEvents: 'none',
        backgroundColor: theme.color('bg-selected') }} />}
      {titleRow}{tailRow}
    </View>
  </View>;
}

// Standard album view: consumes one key-only node level and emits narrow node
// events. Nesting, rename, drag, and context menus stay with OcTree; cards
// show their actions inline.
export function OcAlbum(props: OcAlbumProps) {
  const theme = useOcTheme();
  const cardRefs = new Map<OcNodeKey, ViewRef>();
  let plainActive: OcNodeKey | null = null;
  let plainAnchor: OcNodeKey | null = null;
  const setActive = (key: OcNodeKey | null) => { plainActive = key; activeKey.set(key); };
  const entries = (): AlbumEntry[] => {
    const data = props.data;
    return data.rootKeys.flatMap(key => {
      const item = data.items.get(key);
      return item ? [{ key, item }] : [];
    });
  };
  const selectedKeys = () => props.selectedKeys ?? [];
  const isSelected = (key: OcNodeKey) => selectedKeys().includes(key);
  const activeKey = linkedSignal<OcNodeKey | null>(() => {
    const list = entries();
    if (plainActive && list.some(e => e.key === plainActive && !e.item.disabled)) return plainActive;
    return list.find(e => !e.item.disabled)?.key ?? null;
  });
  const focusCard = (key: OcNodeKey) => { setActive(key); cardRefs.get(key)?.focus(); };
  const emitSelectionIntent = (key: OcNodeKey, toggle: boolean, range: boolean) => {
    const list = entries();
    const resolution = resolveNodeSelection({
      mode: props.selectionMode ?? 'single', orderedEntries: list,
      indexByKey: new Map(list.map((e, i) => [e.key, i])),
      selectedKeys: selectedKeys(), triggerKey: key, anchorKey: plainAnchor, toggle, range,
    });
    if (!resolution) return;
    if (resolution.movesAnchor) plainAnchor = key;
    props.onSelectionChange?.({ triggerKey: key, selectedKeys: resolution.selectedKeys });
  };
  const handlePress = (key: OcNodeKey) => (e: PressEvent) => {
    if (props.data.items.get(key)?.disabled) return;
    if (e.clickCount >= 2) {
      if ((props.activationMode ?? 'double-click') === 'double-click') props.onNodeActivate?.({ key });
      return;
    }
    focusCard(key);
    emitSelectionIntent(key, e.modifiers.control || e.modifiers.platform, e.modifiers.shift);
    if ((props.activationMode ?? 'double-click') === 'single-click') props.onNodeActivate?.({ key });
  };
  const handleAuxClick = (key: OcNodeKey) => (e: AuxClickEvent) => {
    if (e.button !== 'middle' || props.data.items.get(key)?.disabled) return;
    emitSelectionIntent(key, e.modifiers.control || e.modifiers.platform, e.modifiers.shift);
  };
  const moveActiveCard = (key: OcNodeKey, step: number) => {
    const keys = entries().filter(e => !e.item.disabled).map(e => e.key);
    const index = keys.indexOf(key);
    if (index < 0) return;
    const next = keys[Math.min(keys.length - 1, Math.max(0, index + step))];
    if (next) focusCard(next);
  };
  const handleKeyDown = (key: OcNodeKey) => (e: KeyEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') moveActiveCard(key, 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') moveActiveCard(key, -1);
    else if (e.key === 'Enter' || e.key === ' ') {
      emitSelectionIntent(key, e.modifiers.control || e.modifiers.platform, e.modifiers.shift);
      props.onNodeActivate?.({ key });
    }
  };
  const setCardRef = (key: OcNodeKey) => (node: ViewRef | null) => {
    if (node) cardRefs.set(key, node); else cardRefs.delete(key);
  };
  const layout = () => props.layout ?? 'cover';
  const minWidth = () => theme.number(layout() === 'tile' ? 'album-tile-min-width' : 'album-card-min-width');
  const cards = () => entries().map(entry => <OcAlbumCard entry={entry}
    layout={layout()} selected={isSelected(entry.key)}
    selectable={(props.selectionMode ?? 'single') !== 'none'}
    focusable={activeKey() === entry.key && !entry.item.disabled}
    actionVisibility={props.actionVisibility === 'always' || isSelected(entry.key) ? 'always' : 'on-interaction'}
    setRef={setCardRef(entry.key)} onPress={handlePress(entry.key)}
    onAuxClick={handleAuxClick(entry.key)} onKeyDown={handleKeyDown(entry.key)}
    onFocus={() => setActive(entry.key)}
    onAction={actionKey => props.onAction?.({ key: entry.key, actionKey, source: 'inline' })} />);
  const list = () => entries().length === 0 && props.placeholder
    ? <View style={{ padding: theme.number('space-lg'), alignItems: 'center' }}>
        <OcText tone="muted" size="sm">{props.placeholder}</OcText>
      </View>
    : <View role={(props.selectionMode ?? 'single') === 'none' ? 'list' : 'listbox'}
        style={{
          display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${minWidth()}px, 1fr))`,
          minWidth: 0, alignItems: 'flex-start', gap: theme.number(layout() === 'tile' ? 'space-xs' : 'space-sm'),
          padding: theme.number('space-sm'),
        }}>{cards()}</View>;
  if (!props.fill) return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel}
    ref={props.ref} style={[{ minWidth: 0 }, props.style]}>{list()}</View>;
  return <Scroll testID={props.testID} accessibilityLabel={props.accessibilityLabel}
    ref={(node: ScrollRef | null) => { if (node && typeof props.ref === 'function') props.ref(node); }}
    style={[{ height: '100%', minWidth: 0 }, props.style]}>{list()}</Scroll>;
}
