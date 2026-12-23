import { signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcSlider } from '../../components/standard/OcSlider';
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
  // In wipe mode both stage slots see the *same* viewport and camera; only their clip differs.
  const cut = () => Math.round(width() * (split() ? props.divider : 0.5));
  return <View testID="cde-diff" style={{ flex: 1, minHeight: 0 }}>
    <View style={{ flex: 1, flexDirection: 'row', overflow: 'hidden' }} onLayout={e => width.set(e.bounds.size.width)}>
      <View testID="cde-before" style={{ width: cut(), overflow: 'hidden' }}>
        <View style={{ width: split() ? width() : cut(), flex: 1 }}>
          <Stage {...props.viewport} side="before" revision={props.revisions.before} />
        </View>
      </View>
      <View testID="cde-after" style={{ flex: 1, overflow: 'hidden' }}>
        <View style={{ width: split() ? width() : width() - cut(), left: split() ? -cut() : 0, flex: 1 }}>
          <Stage {...props.viewport} side="after" revision={props.revisions.after} />
        </View>
      </View>
      <View style={{ pointerEvents: 'none', position: 'absolute', left: cut(), width: 1, top: 0, bottom: 0,
        backgroundColor: theme.color('accent') }} />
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
