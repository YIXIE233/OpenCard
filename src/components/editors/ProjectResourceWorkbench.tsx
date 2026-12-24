import { signal, untracked, View } from 'nsh';
import type { JSX } from 'nsh';
import { OcDock, resolveDockGeometry } from '../standard/OcDock';
import type { DockSide } from '../standard/OcDock';
import { OcCard } from '../standard/OcCard';
import type { OcCardAction } from '../standard/OcCard';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';

export interface ResourceLayout {
  leftDockExtent?: number;
  rightDockExtent?: number;
  leftExpandedDockExtent?: number;
  rightExpandedDockExtent?: number;
  rightTopHeight?: number;
}
export interface ResourcePanel { title: string; actions?: readonly OcCardAction[]; content: JSX.Element }
export interface ResourceWorkbenchProps {
  layoutKey: string;
  layout?: ResourceLayout;
  leading?: ResourcePanel;
  inspector?: ResourcePanel;
  footer?: ResourcePanel;
  append?: JSX.Element;
  fullBleed?: boolean;
  stage(insets: { left: number; right: number }): JSX.Element;
  onAction?(payload: { key: string }): void;
  onLayoutChange?(key: string, layout: ResourceLayout): void;
}

const geometry = {
  collapsedExtent: 0, minExtent: 280, maxExtent: 420,
  expandDragThreshold: 28, collapseDragThreshold: 70,
};

function restored(value: unknown, fallback = geometry.minExtent) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return value <= 0 ? 0 : Math.max(geometry.minExtent, Math.min(geometry.maxExtent, value));
}

export function ProjectResourceWorkbench(props: ResourceWorkbenchProps) {
  const theme = useOcTheme();
  const config = { ...geometry, floatingGap: theme.number('space-xs') };
  const width = signal(0);
  const initial = untracked(() => props.layout);
  const extent = { left: signal(restored(initial?.leftDockExtent)), right: signal(restored(initial?.rightDockExtent)) };
  const expanded = {
    left: restored(initial?.leftExpandedDockExtent, extent.left()) || geometry.minExtent,
    right: restored(initial?.rightExpandedDockExtent, extent.right()) || geometry.minExtent,
  };
  const topSize = signal(initial?.rightTopHeight);
  // Only the dock that finished a gesture owns its persisted fields.
  const save = (side: DockSide) => {
    const value = extent[side]();
    if (value >= geometry.minExtent) expanded[side] = value;
    props.onLayoutChange?.(props.layoutKey, side === 'left'
      ? { leftDockExtent: value, leftExpandedDockExtent: expanded.left }
      : { rightDockExtent: value, rightExpandedDockExtent: expanded.right, ...(props.footer ? { rightTopHeight: topSize() } : {}) });
  };
  const inset = (side: DockSide) => resolveDockGeometry(side, extent[side](), config).viewportInset;
  const insets = () => ({ left: props.leading ? inset('left') : 0, right: props.inspector ? inset('right') : 0 });
  const card = (panel?: ResourcePanel) => panel ? <OcCard fill variant="glass" title={panel.title}
    actions={panel.actions} onAction={props.onAction}>{panel.content}</OcCard> : undefined;
  const dock = (side: DockSide, panel?: ResourcePanel) => panel ? <OcDock {...config} side={side}
    testID={'resource-dock-' + side}
    stageWidth={width()} extent={extent[side]()} topSize={topSize()} topMinHeight={160} bottomMinHeight={220}
    splitGap={theme.number('space-sm')} responsiveMinStageWidth={720}
    widthLabel={t(side === 'left' ? 'cardDesigner.layout.resizeLeftSidebar' : 'cardDesigner.layout.resizeRightSidebar')}
    splitLabel={t('projectConfig.resizeSplit')} top={card(panel)} bottom={side === 'right' ? card(props.footer) : undefined}
    onUpdateExtent={extent[side].set} onUpdateTopSize={topSize.set}
    onResizeEnd={() => save(side)} onToggleCollapse={() => {
      extent[side].set(extent[side]() ? 0 : expanded[side]);
      save(side);
    }} /> : null;
  return <View style={{ flex: 1, minHeight: 0, overflow: 'hidden', backgroundColor: theme.color('bg-raised') }}
    onLayout={e => width.set(e.bounds.size.width)}>
    <View style={{ flex: 1, paddingLeft: props.fullBleed ? 0 : insets().left + config.floatingGap,
      paddingRight: props.fullBleed ? 0 : insets().right + config.floatingGap }}>
      {props.stage(insets())}
    </View>
    {props.append ? <View style={{ position: 'absolute', bottom: 12, left: insets().left + 8,
      right: insets().right + 8, alignItems: 'center' }}>
      <OcCard variant="glass" padding={false}>{props.append}</OcCard>
    </View> : null}
    {dock('left', props.leading)}
    {dock('right', props.inspector)}
  </View>;
}
