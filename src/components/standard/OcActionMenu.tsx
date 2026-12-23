import { cleanup, effect, Scroll, signal, View } from 'nsh';
import type { JSX, KeyEvent, ViewRef } from 'nsh';
import { isFocusOpenSuppressed, withFocusOpenSuppressed } from '../../foundation/overlayGroups';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';
import { actionAccessibleLabel, actionTitleText, formatActionBadge, hasActionBadge } from './actionBadge';
import { actionChildren, hasActionChildren } from './actionTypes';
import type { OcActionDefinition, OcActionMenuEntry } from './actionTypes';
import { inlineMarkupToText } from './inlineMarkup';
import { OcInlineMarkup } from './OcInlineMarkup';
import { OcOverlayMarker } from './OcOverlayMarker';
import { OcShortcut } from './OcShortcut';

export type { OcActionDefinition, OcActionDivider, OcActionMenuEntry } from './actionTypes';
export interface OcActionMenuHandle { focusFirst: () => void }
export type OcRenderMenu = (ctx: {
  actions: readonly OcActionMenuEntry[];
  onSelect: (key: string) => void;
  close: () => void;
}) => JSX.Element;

export interface OcActionMenuProps extends OcViewProps {
  actions: readonly OcActionMenuEntry[];
  overlayKey: string;
  onSelect?: (key: string) => void;
  onClose?: (restoreFocus: boolean) => void;
  maxHeight?: number;
  menuRef?: (handle: OcActionMenuHandle | null) => void;
}

const CLOSE_DELAY_MS = 90;
const SUBLAYER_SUFFIX = '/sub';

export function OcActionMenu(props: OcActionMenuProps) {
  const theme = useOcTheme();
  const openBranch = signal<string | null>(null);
  const branchRefs = new Map<string, ViewRef | null>();
  let subHandle: OcActionMenuHandle | null = null;
  let branchTimer: number | undefined;
  let layerTimer: number | undefined;
  let focusSublayerOnMount = false;

  const isSubmenu = () => props.overlayKey.endsWith(SUBLAYER_SUFFIX);
  const sublayerGroup = () => props.overlayKey + SUBLAYER_SUFFIX;

  const openBranchAction = (): OcActionDefinition | null => {
    const branch = openBranch();
    if (!branch) return null;
    const action = props.actions.find(
      (e): e is OcActionDefinition => e.type !== 'divider' && e.key === branch,
    );
    return action && action.disabled !== true && hasActionChildren(action) ? action : null;
  };

  const cancelBranch = () => { if (branchTimer !== undefined) { clearTimeout(branchTimer); branchTimer = undefined; } };
  const cancelLayer = () => { if (layerTimer !== undefined) { clearTimeout(layerTimer); layerTimer = undefined; } };
  const keepOpen = () => { cancelBranch(); cancelLayer(); };
  const scheduleBranchClose = (branch: string) => {
    cancelBranch();
    branchTimer = setTimeout(() => {
      branchTimer = undefined;
      if (openBranch() === branch) openBranch.set(null);
    }, CLOSE_DELAY_MS);
  };
  const scheduleLayerClose = () => {
    if (!isSubmenu()) return;
    cancelLayer();
    layerTimer = setTimeout(() => { layerTimer = undefined; props.onClose?.(false); }, CLOSE_DELAY_MS);
  };
  const dismissSublayer = () => { openBranch.set(null); };

  const openBranchFor = (entry: OcActionDefinition) => {
    if (entry.disabled || !hasActionChildren(entry)) return;
    cancelBranch();
    if (openBranch() !== entry.key) { openBranch.set(entry.key); focusSublayerOnMount = false; }
  };

  const enabledRefs = (): ViewRef[] => props.actions
    .filter((e): e is OcActionDefinition => e.type !== 'divider' && !e.disabled)
    .map(e => branchRefs.get(e.key))
    .filter((r): r is ViewRef => !!r);

  const focusFirst = () => { enabledRefs()[0]?.focus(); };
  const focusAt = (index: number) => {
    const refs = enabledRefs();
    if (!refs.length) return;
    refs[((index % refs.length) + refs.length) % refs.length]?.focus();
  };

  effect(() => {
    props.menuRef?.({ focusFirst });
    return () => { props.menuRef?.(null); };
  });
  cleanup(() => { cancelBranch(); cancelLayer(); subHandle = null; });

  const onRowKeyDown = (entry: OcActionDefinition, e: KeyEvent) => {
    const refs = enabledRefs();
    const enabledIdx = props.actions
      .filter((x): x is OcActionDefinition => x.type !== 'divider' && !x.disabled)
      .findIndex(x => x.key === entry.key);
    if (e.key === 'ArrowDown') { focusAt(enabledIdx + 1); }
    else if (e.key === 'ArrowUp') { focusAt(enabledIdx - 1); }
    else if (e.key === 'Home') { focusAt(0); }
    else if (e.key === 'End') { focusAt(refs.length - 1); }
    else if (e.key === 'ArrowRight') {
      if (hasActionChildren(entry) && !entry.disabled) {
        openBranchFor(entry);
        focusSublayerOnMount = true;
        queueMicrotask(() => { if (focusSublayerOnMount) subHandle?.focusFirst(); });
      }
    } else if (e.key === 'ArrowLeft') {
      if (openBranchAction()) {
        const branchKey = openBranch();
        withFocusOpenSuppressed(() => {
          openBranch.set(null);
          if (branchKey) branchRefs.get(branchKey)?.focus();
        });
      } else if (isSubmenu()) {
        props.onClose?.(true);
      }
    } else if (e.key === 'Escape') {
      props.onClose?.(true);
    }
  };

  const row = (entry: OcActionMenuEntry) => {
    if (entry.type === 'divider') {
      return (
        <View
          style={{
            height: hairline(), backgroundColor: theme.color('border-muted'),
            marginVertical: theme.number('space-2xs'),
            marginHorizontal: theme.number('space-xs'),
          }}
        />
      );
    }
    const hasKids = hasActionChildren(entry);
    const active = entry.active === true || (hasKids && openBranch() === entry.key);
    const labelText = inlineMarkupToText(entry.title ?? entry.key);
    const titleText = actionTitleText(entry);
    return (
      <View
        testID={props.overlayKey + ':' + entry.key}
        ref={(n: ViewRef | null) => {
          if (n) branchRefs.set(entry.key, n); else branchRefs.delete(entry.key);
        }}
        role="menuitem" focusable={!entry.disabled} disabled={entry.disabled}
        accessibilityState={{ disabled: entry.disabled, expanded: hasKids ? active : undefined, hasPopup: hasKids || undefined }}
        accessibilityLabel={actionAccessibleLabel(labelText, entry.badgeLabel)}
        accessibilityDescription={titleText && titleText !== labelText ? titleText : undefined}
        onMouseEnter={() => { keepOpen(); if (hasKids) openBranchFor(entry); }}
        onMouseLeave={() => {
          if (hasKids) scheduleBranchClose(entry.key);
          scheduleLayerClose();
        }}
        onFocus={() => {
          keepOpen();
          if (hasKids && !isFocusOpenSuppressed()) openBranchFor(entry);
        }}
        onFocusOut={() => { scheduleLayerClose(); }}
        onPress={() => {
          if (entry.disabled) return;
          if (hasKids) openBranchFor(entry);
          else props.onSelect?.(entry.key);
        }}
        onKeyDown={e => onRowKeyDown(entry, e)}
        captureKeys={['up', 'down', 'left', 'right', 'home', 'end', 'escape']}
        style={[{
          flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'),
          paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-2xs'),
          minHeight: theme.number('size-md'), borderRadius: theme.number('radius-control'),
          backgroundColor: active ? theme.color('bg-selected') : 'transparent',
          opacity: entry.disabled ? theme.number('opacity-disabled') : 1,
        }]}
      >
        {entry.thumbnailStyle ? (
          <View
            accessibilityLabel={entry.thumbnailLabel ?? entry.title ?? entry.key}
            style={[entry.thumbnailStyle, {
              width: theme.number('icon-size-sm'), height: theme.number('icon-size-sm'),
              flexShrink: 0,
            }]}
          />
        ) : entry.icon ? (
          <OcIcon name={entry.icon} tone={entry.iconTone} size="sm" />
        ) : (
          <View style={{ width: theme.number('icon-size-sm'), flexShrink: 0 }} />
        )}
        <View style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
          <OcInlineMarkup source={entry.title ?? entry.key} />
        </View>
        {hasActionBadge(entry.badge) ? (
          <View
            accessibilityElementsHidden
            style={{
              backgroundColor: theme.color('bg-accent-subtle'),
              borderRadius: theme.number('radius-pill'),
              paddingHorizontal: theme.number('space-2xs'),
              paddingVertical: 1,
            }}
          >
            <OcText size="xs" tone="accent">{formatActionBadge(entry.badge)}</OcText>
          </View>
        ) : null}
        {entry.shortcut?.length ? <OcShortcut parts={entry.shortcut} decorative /> : null}
        {hasKids ? <OcIcon name="mdiChevronRight" size="sm" tone="muted" /> : null}
      </View>
    );
  };

  const submenu = (branch: OcActionDefinition) => (
    <OcOverlayMarker group={sublayerGroup()} anchor={branchRefs.get(branch.key) ?? null}
      placement="right-start" maxHeight={480} open onClose={dismissSublayer}>
      <View onMouseEnter={keepOpen} onFocusIn={keepOpen}>
        <OcActionMenu actions={actionChildren(branch)} overlayKey={sublayerGroup()} onSelect={props.onSelect}
          onClose={restore => withFocusOpenSuppressed(() => {
            openBranch.set(null);
            if (restore) branchRefs.get(branch.key)?.focus();
          })}
          menuRef={h => {
            subHandle = h;
            if (h && focusSublayerOnMount) {
              focusSublayerOnMount = false;
              h.focusFirst();
            }
          }} />
      </View>
    </OcOverlayMarker>
  );

  return (
    <View
      testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
      role="menu"
      onMouseEnter={keepOpen}
      onMouseLeave={scheduleLayerClose}
      onFocusIn={keepOpen}
      onFocusOut={scheduleLayerClose}
      style={[{
        minWidth: 156, padding: theme.number('space-2xs'),
        borderRadius: theme.number('radius-control'),
        backgroundColor: theme.color('bg-surface'),
        borderWidth: hairline(), borderColor: theme.color('border-default'),
        boxShadow: theme.token('shadow-lg'),
      }, props.style]}
    >
      <Scroll style={{ maxHeight: props.maxHeight ?? 480 }}>
        <View>{props.actions.map(row)}</View>
      </Scroll>
      {openBranchAction() ? submenu(openBranchAction()!) : null}
    </View>
  );
}
