/**
 * Interactive board stage for the .ocstate studio.
 *
 * Coordinates are millimetres. The camera (pan + scale) lives in local
 * signals; hit-testing runs in world space through hitTestOcstateScene so
 * rotated entities stay clickable. Selection and rotation edits leave the
 * stage as structured intents through the callbacks the editor wires to
 * OcstateStudioPorts - this component never touches the document.
 */
import { effect, PanResponder, signal, View } from 'nsh';
import type { GestureResponderEvent, KeyEvent, WheelEvent } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcEmpty } from '../../components/base/OcEmpty';
import { OcText } from '../../components/base/OcText';
import { OcVisual } from '../../components/base/OcVisual';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import { hitTestOcstateScene } from './ocstateScene';
import type {
  OcstateProjection,
  OcstateSceneNodeProjection,
  OcstateSceneSlotProjection,
} from './ocstateTypes';

export interface OcstateStageProps {
  projection: OcstateProjection;
  selectedEntityId: string | null;
  onSelect: (entityId: string | null) => void;
  onRotate: (entityId: string, degrees: number) => void;
}

const MIN_SCALE = 0.05;
const MAX_SCALE = 40;
const PHYSICAL_SCALE = 96 / 25.4;
const clampScale = (value: number): number =>
  Math.max(MIN_SCALE, Math.min(MAX_SCALE, value));

interface NodeProps {
  node: OcstateSceneNodeProjection;
  scale: number;
  selectedId: string | null;
  onRotate: (entityId: string, degrees: number) => void;
}

function SlotFrame(props: SlotFrameProps) {
  const theme = useOcTheme();
  const slot = props.slot;
  const line = () => Math.max(0.05, 1 / Math.max(props.scale, 0.001));
  return (
    <View
      testID={'ocstate-slot-' + slot.name}
      style={{
        position: 'absolute', left: slot.x, top: slot.y, width: slot.w, height: slot.h,
        outlineWidth: line(), outlineColor: theme.staticColor('border-muted'),
      }}
    >
      {props.labelled && slot.children.length > 0 ? (
        <OcText size="xs" tone="muted" style={{ fontSize: Math.max(2, 6 / Math.max(props.scale, 0.05)) }}>
          {slot.name + ' ×' + String(slot.children.length)}
        </OcText>
      ) : null}
      {slot.children.map((child) => (
        <OcstateStageNode
          node={child} scale={props.scale} selectedId={props.selectedId} onRotate={props.onRotate}
        />
      ))}
    </View>
  );
}

interface SlotFrameProps {
  slot: OcstateSceneSlotProjection;
  scale: number;
  labelled: boolean;
  selectedId: string | null;
  onRotate: (entityId: string, degrees: number) => void;
}

function OcstateStageNode(props: NodeProps) {
  const theme = useOcTheme();
  const node = props.node;
  const selected = () => node.id === props.selectedId;
  const line = () => Math.max(0.05, (selected() ? 2 : 1) / Math.max(props.scale, 0.001));
  const rotate45 = (): number => {
    const next = (((node.rotation + 45 + 180) % 360) + 360) % 360 - 180;
    return next === -180 ? 180 : next;
  };
  return (
    <View
      testID={'ocstate-node-' + node.id}
      accessibilityLabel={node.id}
      style={{
        position: 'absolute', left: node.x, top: node.y, width: node.w, height: node.h,
        backgroundColor: node.imageSrc ? theme.color('bg-surface') : theme.color('bg-input'),
        outlineWidth: line(),
        outlineColor: theme.staticColor(selected() ? 'border-accent' : node.placeholder ? 'danger' : 'border-default'),
        transform: node.rotation ? [{ rotate: String(node.rotation) + 'deg' }] : undefined,
      }}
    >
      {node.imageSrc ? (
        <OcVisual
          visual={{ type: 'image', src: node.imageSrc, label: node.id }}
          style={{ width: '100%', height: '100%' }}
        />
      ) : (
        <OcText
          size="xs" tone={node.placeholder ? 'danger' : 'muted'}
          style={{ fontSize: Math.max(2, 6 / Math.max(props.scale, 0.05)) }}
        >
          {node.id}
        </OcText>
      )}
      {node.slots.map((slot) => (
        <SlotFrame
          slot={slot} scale={props.scale} labelled={selected()}
          selectedId={props.selectedId} onRotate={props.onRotate}
        />
      ))}
      {selected() ? (
        <OcButton
          testID={'ocstate-rotate-handle-' + node.id}
          accessibilityLabel={'Rotate ' + node.id}
          label="+45°"
          size="sm"
          variant="outline"
          onPress={() => props.onRotate(node.id, rotate45())}
        />
      ) : null}
    </View>
  );
}

export function OcstateStage(props: OcstateStageProps) {
  const theme = useOcTheme();
  const panX = signal(0);
  const panY = signal(0);
  const scale = signal(1);
  const viewW = signal(0);
  const viewH = signal(0);
  let dragStartX = 0;
  let dragStartY = 0;
  let panStartX = 0;
  let panStartY = 0;
  let moved = false;
  let lastFitKey = '';

  const rootNode = (): OcstateSceneNodeProjection | null => props.projection.root;
  const fit = (): void => {
    const root = rootNode();
    if (!root || viewW() <= 0 || viewH() <= 0) return;
    const next = clampScale(Math.min((viewW() - 64) / root.w, (viewH() - 64) / root.h));
    scale.set(next);
    panX.set(Math.max(0, (viewW() - root.w * next) / 2));
    panY.set(Math.max(0, (viewH() - root.h * next) / 2));
  };
  const zoomAt = (nextScale: number, anchorX: number, anchorY: number): void => {
    const current = scale();
    const clamped = clampScale(nextScale);
    const worldX = (anchorX - panX()) / current;
    const worldY = (anchorY - panY()) / current;
    scale.set(clamped);
    panX.set(anchorX - worldX * clamped);
    panY.set(anchorY - worldY * clamped);
  };
  const zoomBy = (factor: number): void =>
    zoomAt(scale() * factor, viewW() / 2, viewH() / 2);

  effect(() => {
    const root = rootNode();
    const key = root ? root.id + ':' + String(viewW()) + 'x' + String(viewH()) : '';
    if (root && viewW() > 0 && viewH() > 0 && key !== lastFitKey) {
      lastFitKey = key;
      queueMicrotask(fit);
    }
  });

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e: GestureResponderEvent) => {
      dragStartX = e.pageX;
      dragStartY = e.pageY;
      panStartX = panX();
      panStartY = panY();
      moved = false;
    },
    onPanResponderMove: (e: GestureResponderEvent) => {
      const dx = e.pageX - dragStartX;
      const dy = e.pageY - dragStartY;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (moved) {
        panX.set(panStartX + dx);
        panY.set(panStartY + dy);
      }
    },
    onPanResponderEnd: (e: GestureResponderEvent) => {
      if (moved) return;
      const worldX = (e.locationX - panX()) / scale();
      const worldY = (e.locationY - panY()) / scale();
      props.onSelect(hitTestOcstateScene(rootNode(), worldX, worldY));
    },
    onPanResponderRelease: () => {},
    onPanResponderTerminate: () => {},
  });

  const handleWheel = (event: WheelEvent): void => {
    const mode = String(event.deltaMode);
    const delta = Math.max(-240, Math.min(240, event.delta.y * (mode === 'lines' ? 16 : mode === 'pages' ? viewH() : 1)));
    if (!delta) return;
    zoomAt(scale() * Math.exp(-0.0015 * delta), event.position.x, event.position.y);
  };

  const handleKeyDown = (e: KeyEvent): void => {
    const key = e.key;
    if (key === '+' || key === '=') { zoomBy(1.25); return; }
    if (key === '-') { zoomBy(0.8); return; }
    if (key === '0') { fit(); return; }
    if (key === 'Escape') { props.onSelect(null); return; }
    if (key === 'ArrowLeft') { panX.set(panX() + 32); return; }
    if (key === 'ArrowRight') { panX.set(panX() - 32); return; }
    if (key === 'ArrowUp') { panY.set(panY() + 32); return; }
    if (key === 'ArrowDown') { panY.set(panY() - 32); return; }
    if ((key === '[' || key === ']') && props.selectedEntityId) {
      const entity = props.projection.entities.find((item) => item.id === props.selectedEntityId);
      const current = entity?.rotation ?? 0;
      const delta = key === ']' ? 15 : -15;
      let next = current + delta;
      if (next > 180) next -= 360;
      if (next < -180) next += 360;
      props.onRotate(props.selectedEntityId, next % 360 === 0 ? 0 : next);
    }
  };

  const zoomLabel = (): string =>
    String(Math.round((scale() / PHYSICAL_SCALE) * 100)) + '%';

  const toolbar = (
    <View
      accessibilityLabel={t('ocstateEditor.controls')}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
        padding: theme.number('space-2xs'),
      }}
    >
      <OcButton
        label={t('cardDesigner.shortcuts.zoomOut')} size="sm" variant="ghost"
        onPress={() => zoomBy(0.8)}
      />
      <OcButton
        label={t('cardDesigner.shortcuts.fitViewport')} size="sm" variant="ghost"
        onPress={() => fit()}
      />
      <OcButton
        label="100%" size="sm" variant="ghost"
        onPress={() => zoomAt(PHYSICAL_SCALE, viewW() / 2, viewH() / 2)}
      />
      <OcButton
        label={t('cardDesigner.shortcuts.zoomIn')} size="sm" variant="ghost"
        onPress={() => zoomBy(1.25)}
      />
      <OcText testID="ocstate-zoom" numeric>{zoomLabel()}</OcText>
    </View>
  );

  return (
    <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      {toolbar}
      {props.projection.readError ? (
        <OcEmpty icon="mdiAlertOutline" label={props.projection.readError.message} fill />
      ) : rootNode() ? (
        <View
          testID="ocstate-stage"
          accessibilityLabel={t('ocstateEditor.viewport', {
            name: String(props.projection.fileName ?? rootNode()?.id),
          })}
          focusable
          onKeyDown={handleKeyDown}
          onPress={e => { if (e.clickCount === 2) fit(); }}
          onWheel={handleWheel}
          onLayout={(e) => { viewW.set(e.bounds.size.width); viewH.set(e.bounds.size.height); }}
          style={{
            flex: 1, overflow: 'hidden', backgroundColor: theme.color('bg-base'),
            borderWidth: hairline(), borderColor: theme.color('border-muted'),
          }}
          {...pan.panHandlers}
        >
          <View
            style={{
              position: 'absolute', left: 0, top: 0,
              width: rootNode()!.w, height: rootNode()!.h, transformOrigin: [0, 0],
              transform: [
                { translateX: panX() }, { translateY: panY() }, { scale: scale() },
              ],
            }}
          >
            <Each of={[rootNode()!]}>{root =>
              <OcstateStageNode node={root()} scale={scale()} selectedId={props.selectedEntityId} onRotate={props.onRotate} />
            }</Each>
          </View>
        </View>
      ) : (
        <OcEmpty icon="mdiTableLarge" label={t('ocstateEditor.empty')} fill />
      )}
    </View>
  );
}
