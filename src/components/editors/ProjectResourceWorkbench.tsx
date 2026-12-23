import { signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { OcDock, resolveDockGeometry } from '../standard/OcDock';
import type { DockSide } from '../standard/OcDock';
import { OcCard } from '../standard/OcCard';
import type { OcCardAction } from '../standard/OcCard';
import { t } from '../../foundation/i18n';

export interface ResourceLayout { left: number; right: number; topSize?: number }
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
  collapsedExtent: 0, minExtent: 200, maxExtent: 520, floatingGap: 8,
  expandDragThreshold: 44, collapseDragThreshold: 56,
};

export function ProjectResourceWorkbench(props: ResourceWorkbenchProps) {
  const width = signal(0);
  const layout = signal<ResourceLayout>(props.layout ?? { left: 230, right: 280 });
  const update = (next: Partial<ResourceLayout>) => layout.set({ ...layout(), ...next });
  const save = () => props.onLayoutChange?.(props.layoutKey, layout());
  const inset = (side: DockSide) => resolveDockGeometry(side, layout()[side], geometry).viewportInset;
  const insets = () => ({ left: props.leading ? inset('left') : 0, right: props.inspector ? inset('right') : 0 });
  const card = (panel?: ResourcePanel) => panel ? <OcCard fill variant="glass" title={panel.title}
    actions={panel.actions} onAction={props.onAction}>{panel.content}</OcCard> : undefined;
  const dock = (side: DockSide, panel?: ResourcePanel) => panel ? <OcDock {...geometry} side={side}
    stageWidth={width()} extent={layout()[side]} topSize={layout().topSize} topMinHeight={120} bottomMinHeight={100}
    splitGap={8} responsiveMinStageWidth={380}
    widthLabel={t(side === 'left' ? 'cardDesigner.layout.resizeLeftSidebar' : 'cardDesigner.layout.resizeRightSidebar')}
    splitLabel={t('projectConfig.resizeSplit')} top={card(panel)} bottom={side === 'right' ? card(props.footer) : undefined}
    onUpdateExtent={value => update({ [side]: value })} onUpdateTopSize={topSize => update({ topSize })}
    onResizeEnd={save} onToggleCollapse={() => { update({ [side]: layout()[side] ? 0 : 240 }); save(); }} /> : null;
  return <View style={{ flex: 1, overflow: 'hidden' }} onLayout={e => width.set(e.bounds.size.width)}>
    <View style={{ flex: 1, paddingLeft: props.fullBleed ? 0 : insets().left + 8,
      paddingRight: props.fullBleed ? 0 : insets().right + 8 }}>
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
