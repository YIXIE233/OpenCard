import { signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcSlider } from '../../components/standard/OcSlider';
import { OcResizeHandle } from '../../components/standard/OcResizeHandle';
import { useStageHost } from '../card-rendering/stageHost';
import type { StageControls, StageHost } from '../card-rendering/stageHost';
import type { Camera } from '../card-rendering/cameraMath';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { RevisionPair, ViewportSlot, ViewportSlotProps } from './designerPorts';

export type DiffMode = 'split' | 'side-by-side';
interface DiffProps {
  stage: ViewportSlot;
  viewport: Omit<ViewportSlotProps, 'revision' | 'side'>;
  revisions: RevisionPair;
  mode: DiffMode;
  divider: number;
  setDivider(value: number): void;
  toggle(): void;
}

export function CdeDiffOverlay(props: DiffProps) {
  const theme = useOcTheme();
  const Stage = props.stage;
  const width = signal(0);
  const split = () => props.mode === 'split';
  const controls: (StageControls | null)[] = [null, null];
  let last: Camera | undefined;
  const sync = (i: number): StageHost => ({
    role: 'comparison',
    register(api) { controls[i] = api; },
    camera(cam) {
      if (last === cam || (cam.zoom === last?.zoom && cam.panX === last.panX && cam.panY === last.panY)) return;
      last = cam;
      controls[1 - i]?.setCamera(cam);
    },
  });
  const left = sync(0), right = sync(1);
  // In wipe mode both stage slots see the *same* viewport and camera; only their clip differs.
  const cut = () => Math.round(width() * (split() ? props.divider : 0.5));
  return <View testID="cde-diff" style={{ flex: 1, minHeight: 0 }}>
    <View style={{ flex: 1, flexDirection: 'row', overflow: 'hidden' }} onLayout={e => width.set(e.bounds.size.width)}>
      <View testID="cde-before" style={{ width: cut(), overflow: 'hidden' }}>
        <View style={{ width: split() ? width() : cut(), flex: 1 }}>
          <useStageHost.Provider value={left}>
            <Stage {...props.viewport} interactiveViewport readOnlyDocument side="before" revision={props.revisions.before} />
          </useStageHost.Provider>
        </View>
      </View>
      <View testID="cde-after" style={{ flex: 1, overflow: 'hidden' }}>
        <View style={{ width: split() ? width() : width() - cut(), left: split() ? -cut() : 0, flex: 1 }}>
          <useStageHost.Provider value={right}>
            <Stage {...props.viewport} interactiveViewport readOnlyDocument side="after" revision={props.revisions.after} />
          </useStageHost.Provider>
        </View>
      </View>
      <View style={{ pointerEvents: 'none', position: 'absolute', left: cut(), width: 1, top: 0, bottom: 0,
        backgroundColor: theme.color('accent') }} />
      {split() && <OcResizeHandle orientation="vertical" appearance="invisible" testID="cde-diff-drag"
        label={t('cardDesigner.viewportStatus.diffSplit')} minimum={0} maximum={1} value={props.divider}
        unitsPerPixel={1 / Math.max(1, width())} step={0.01} onUpdateValue={props.setDivider}
        style={{ position: 'absolute', left: cut() - 5, top: 0, bottom: 0, width: 10 }} />}
    </View>
    <View style={{ flexDirection: 'row', padding: 5, alignItems: 'center', gap: 8, backgroundColor: theme.color('bg-raised') }}>
      <OcText mono size="sm">{props.revisions.before.slice(0, 7)}</OcText>
      <OcSlider testID="cde-divider" min={0} max={1} step={0.01} value={props.divider} disabled={!split()}
        style={{ flex: 1 }} onPreview={props.setDivider} onCommit={props.setDivider} />
      <OcText mono size="sm">{props.revisions.after.slice(0, 7)}</OcText>
      <OcButton testID="cde-diff-mode" size="sm" variant="soft" label={split() ? '◧' : '▯▯'} onPress={props.toggle} />
    </View>
  </View>;
}
