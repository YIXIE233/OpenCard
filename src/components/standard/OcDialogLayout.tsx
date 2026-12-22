import { cleanup, PanResponder, Scroll, signal, View } from 'nsh';
import type { GestureResponderEvent, JSX, KeyEvent, ViewRef } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcToken } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';

export type OcDialogSize = 'sm' | 'md' | 'lg' | 'xl';

export interface OcDialogLayoutProps extends OcViewProps {
  sidebar?: boolean;
  size?: OcDialogSize;
  label: string;
  tooltip?: string;
  sidebarContent?: JSX.Element;
  initialOpen?: boolean;
  onSidebarOpenChange?: (open: boolean) => void;
  children?: JSX.Element;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
const EXPAND_THRESHOLD = 28;
const COLLAPSE_THRESHOLD = 70;

export function OcDialogLayout(props: OcDialogLayoutProps) {
  const theme = useOcTheme();
  const open = signal(props.initialOpen ?? true);
  const pull = signal<number | null>(null);
  let node: ViewRef | null = null;
  let dragging = false;
  let startOpen = true;
  let startX = 0;

  const showSidebar = () => props.sidebar !== false && !!props.sidebarContent;
  const expanded = () => showSidebar() && open();
  const mainW = () => theme.number(('dialog-width-' + (props.size ?? 'md')) as OcToken);
  const sidebarW = () => theme.number('dialog-sidebar-width');
  const handleW = () => theme.number('dialog-sidebar-handle-width');
  const totalW = () => mainW() + (expanded() ? sidebarW() + handleW() : 0);

  const setOpen = (v: boolean) => {
    if (open() === v) return;
    open.set(v);
    props.onSidebarOpenChange?.(v);
  };
  const toggle = () => setOpen(!open());

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e: GestureResponderEvent) => {
      startOpen = open();
      dragging = true;
      startX = e.pageX;
      pull.set(0);
      node?.focus();
    },
    onPanResponderMove: (e: GestureResponderEvent) => {
      if (!dragging) return;
      const dx = e.pageX - startX;
      pull.set(startOpen ? clamp(dx, -sidebarW(), 0) : clamp(dx, 0, sidebarW()));
    },
    onPanResponderRelease: () => finishDrag(true),
    onPanResponderEnd: () => finishDrag(true),
    onPanResponderTerminate: () => finishDrag(false),
  });
  const finishDrag = (commit: boolean) => {
    if (!dragging) return;
    const travelled = pull() ?? 0;
    dragging = false;
    pull.set(null);
    if (!commit) return;
    setOpen(startOpen ? travelled > -COLLAPSE_THRESHOLD : travelled >= EXPAND_THRESHOLD);
  };
  cleanup(() => { dragging = false; });

  const handleKeyDown = (e: KeyEvent) => {
    if (e.key === 'Escape' && dragging) finishDrag(false);
  };

  const radius = () => theme.number('radius-control');
  const handleRight = () => (open() ? sidebarW() : 0) - (pull() ?? 0);

  return (
    <View
      testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
      style={[{
        position: 'relative', width: totalW(), maxWidth: '100%',
        minWidth: 0, minHeight: 0,
      }, props.style]}
    >
      <View style={{ width: mainW(), maxWidth: '100%', zIndex: 2, minWidth: 0 }}>
        {props.children}
      </View>
      {showSidebar() ? (
        <>
          <View
            accessibilityLabel={props.label}
            accessibilityElementsHidden={!open()}
            style={{
              pointerEvents: open() ? 'auto' : 'none',
              position: 'absolute', top: radius(), bottom: radius(), right: 0,
              width: sidebarW(), zIndex: 0, overflow: 'hidden',
              backgroundColor: theme.color('bg-surface'),
              borderWidth: hairline(), borderColor: theme.color('border-default'),
              borderRadius: radius(),
              transform: pull() !== null ? [{ translateX: pull() ?? 0 }] : undefined,
              opacity: open() || pull() !== null ? 1 : 0,
            }}
          >
            <View style={{
              paddingHorizontal: theme.number('space-md'), paddingVertical: theme.number('space-sm'),
              borderBottomWidth: hairline(), borderBottomColor: theme.staticColor('border-muted'),
            }}>
              <OcText size="base" bold>{props.label}</OcText>
            </View>
            <Scroll style={{ flex: 1 }} contentStyle={{ padding: theme.number('space-md') }}>
              {props.sidebarContent}
            </Scroll>
          </View>
          <View
            ref={(n: ViewRef | null) => { node = n; }}
            role="button" focusable
            accessibilityLabel={props.tooltip ?? props.label}
            accessibilityDescription={props.tooltip}
            accessibilityState={{ expanded: open() }}
            onPress={e => {
              if (e.clickCount === 2 || e.clickCount === 0) toggle();
            }}
            onKeyDown={handleKeyDown}
            captureKeys={['escape']}
            {...pan.panHandlers}
            style={{
              position: 'absolute', top: radius(), bottom: radius(),
              right: handleRight(), width: handleW(), zIndex: 3,
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <View style={{
              width: theme.number('space-2xs'), height: theme.number('size-md'),
              borderRadius: theme.number('radius-pill'),
              backgroundColor: theme.color('border-muted'),
            }} />
          </View>
        </>
      ) : null}
    </View>
  );
}
