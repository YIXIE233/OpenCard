import { Canvas, cleanup, effect, Overlay, Path2D, Scroll, Shader, shadersAvailable, signal, View } from 'nsh';
import type { CanvasRenderingContext2D, CanvasSize, ViewProps, ViewRef } from 'nsh';
import { t } from '../../foundation/i18n';
import { inlineMarkupToText } from './inlineMarkup';
import { registerDialogRoot } from '../../foundation/overlayScope';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcInlineMarkup } from './OcInlineMarkup';
import { OcProgressBar } from './OcProgressBar';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import type { TutorialSession } from './tutorial';
import { findTutorialSpace, tutorialConnector } from './tutorialLayout';
import type { TutorialRect } from './tutorialLayout';
import { packHoles, tutorialShield } from './tutorialShield';
export const tutorialMaskShader = `
struct Uniforms { holes: array<vec4f, 64>, count: f32, shade: vec4f }
fn shade(uv: vec2f) -> vec4f {
  let p = uv * nsh.size;
  var distance = 1e6;
  for (var i = 0; i < i32(uniforms.count); i++) {
    let box = uniforms.holes[i];
    let q = abs(p - (box.xy + box.zw) * 0.5) - (box.zw - box.xy) * 0.5;
    let d = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - 4.0;
    distance = min(d, distance);
  }
  let aa = 0.5 / nsh.scale;
  return vec4f(uniforms.shade.rgb, uniforms.shade.a * smoothstep(-aa, aa, distance));
}
`;
const full = { position: 'absolute', top: 0, bottom: 0, right: 0, left: 0 } as const;
export interface OcTutorialProps {
  session?: TutorialSession | null | (() => TutorialSession | null);
  targetRefs?: Readonly<Record<string, ViewRef | undefined>>;
  viewportSize?: { width: number; height: number };
  onComplete?: (value: { tutorialId: string; stepId: string; run: number }) => void;
  onExit?: () => void;
  testID?: string;
  style?: ViewProps['style'];
}
export function OcTutorial(props: OcTutorialProps) {
  const theme = useOcTheme();
  const holes = signal<Array<TutorialRect & { interactive: boolean }>>([], {
    equals: (a, b) => a.length === b.length && a.every((v, i) => v.left === b[i]?.left && v.right === b[i]?.right
      && v.top === b[i]?.top && v.bottom === b[i]?.bottom && v.interactive === b[i]?.interactive),
  });
  const missing = signal(false);
  const viewport = signal(props.viewportSize ?? { width: 0, height: 0 });
  const cardRef = signal<ViewRef | undefined>(undefined);
  let active = true;
  cleanup(() => { active = false; });
  const getSession = (): TutorialSession | null =>
    typeof props.session === 'function'
      ? (props.session as () => TutorialSession | null)()
      : (props.session ?? null);
  const blocking = () => {
    const session = getSession();
    return Boolean(session?.step.blockInteraction ?? session?.definition.blockInteraction);
  };
  let generation = 0;
  async function measureAll(): Promise<void> {
    const current = ++generation;
    const session = getSession();
    if (!session) {
      if (active) { holes.set([]); missing.set(false); }
      return;
    }
    const rects: Array<TutorialRect & { interactive: boolean }> = [];
    let miss = false;
    for (const target of session.step.targets) {
      const ref = props.targetRefs?.[target.key];
      const measured = ref ? await ref.measure().catch(() => null) : null;
      if (!measured) { miss = true; continue; }
      rects.push({
        interactive: target.interactive !== false,
        left: measured.pagePosition.x, top: measured.pagePosition.y,
        right: measured.pagePosition.x + measured.bounds.size.width,
        bottom: measured.pagePosition.y + measured.bounds.size.height,
      });
    }
    if (!active || current !== generation) return;
    holes.set(rects);
    missing.set(miss || rects.length !== session.step.targets.length);
  }
  effect(() => {
    const session = getSession();
    viewport();
    let stopped = false;
    let frame = 0;
    const refresh = async () => {
      await measureAll();
      if (!stopped && session?.step.targets.length) frame = requestAnimationFrame(refresh);
    };
    queueMicrotask(() => { if (!stopped) void refresh(); });
    return () => { stopped = true; cancelAnimationFrame(frame); };
  });
  effect(() => {
    const session = getSession();
    if (!session || !blocking()) return;
    const close = registerDialogRoot('oc-tutorial', {
      blockShortcuts: true,
      onEscape: () => props.onExit?.(),
    });
    return close;
  });
  effect(() => {
    const session = getSession();
    void session?.step.id;
    if (session && !theme.reduced()) {
      try { cardRef()?.animateLayout(); } catch { /* card not laid out yet */ }
    }
  });
  const space = (): TutorialRect => {
    const size = viewport();
    const width = props.viewportSize?.width || size.width;
    const height = props.viewportSize?.height || size.height;
    if (!width || !height) return { left: 8, top: 8, right: 348, bottom: 528 };
    return findTutorialSpace(holes(), width, height, 520);
  };
  const padded = (hole: TutorialRect): TutorialRect => ({
    left: hole.left - 4, top: hole.top - 4, right: hole.right + 4, bottom: hole.bottom + 4,
  });
  const complete = () => {
    const session = getSession();
    if (session && session.step.manual && !missing()) {
      props.onComplete?.({ tutorialId: session.tutorialId, stepId: session.step.id, run: session.run });
    }
  };
  const gpuMask = () => shadersAvailable() && holes().length <= 64;
  const draw = (ctx: CanvasRenderingContext2D, size: CanvasSize) => {
    const { width, height } = size;
    if (!gpuMask()) {
      ctx.fillStyle = theme.staticColor('bg-modal-backdrop');
      ctx.fillRect(0, 0, width, height);
      for (const rect of holes().map(padded)) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top, 4);
        ctx.clip();
        ctx.clearRect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top);
        ctx.restore();
      }
    }
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = theme.staticColor('accent');
    for (const hole of holes()) {
      ctx.stroke(new Path2D(tutorialConnector(space(), padded(hole))));
    }
    ctx.lineWidth = 2;
    for (const hole of holes()) {
      const rect = padded(hole);
      ctx.beginPath();
      ctx.roundRect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top, 4);
      ctx.stroke();
    }
  };
  function render(session: TutorialSession) {
  const last = session.index === session.definition.steps.length - 1;
  const isMissing = missing();
  const isBlocking = blocking();
  const rect = space();
  const interactiveHoles = holes().filter(h => h.interactive);
  const strips = isBlocking ? [] : tutorialShield(interactiveHoles, viewport().width, viewport().height);
  return <Overlay margin={0} style={{ ...full, zIndex: theme.number('z-popover') - 1, pointerEvents: 'box-none' }}
    onCancel={() => props.onExit?.()}>
    <View testID={props.testID ?? 'oc-tutorial-layer'} style={{ ...full, pointerEvents: 'box-none' }}
      onLayout={({ bounds: { size } }) => {
        if (size.width !== viewport().width || size.height !== viewport().height) viewport.set(size);
      }}>
      {gpuMask() && <Shader source={tutorialMaskShader} style={[full, { pointerEvents: 'none' }]}
        uniforms={{ holes: packHoles(holes()), count: holes().length, shade: theme.color('bg-modal-backdrop') }} />}
      <Canvas draw={draw} style={[full, { pointerEvents: 'none' }]} />
      {isBlocking
        ? <View testID="oc-tutorial-blocker" style={full} focusable={false} onPress={() => {}} onWheel={() => {}} />
        : strips.map((strip) => <View style={{
            position: 'absolute', left: strip.left, top: strip.top,
            width: strip.width, height: strip.height,
          }} focusable={false} onPress={() => {}} onWheel={() => {}} />)}
      {!isBlocking && interactiveHoles.map((hole) => (
        <View style={{
          position: 'absolute', left: hole.right + 4, top: hole.bottom + 4, pointerEvents: 'none',
        }}>
          <OcIcon name="mdiMouseLeftClick" tone="accent" size="sm" />
        </View>
      ))}
      <View ref={(node) => cardRef.set(node)} testID="oc-tutorial-card"
        accessibilityLabel={inlineMarkupToText(t(session.definition.title))}
        role={isBlocking ? 'dialog' : 'region'}
        style={[{
          position: 'absolute', left: rect.left, top: rect.top,
          width: rect.right - rect.left, height: rect.bottom - rect.top,
          borderRadius: theme.number('radius-control'),
          borderWidth: hairline(), borderColor: theme.color('border-default'),
          backgroundColor: theme.color('bg-surface'),
          boxShadow: theme.token('shadow-lg'),
          padding: theme.number('space-md'), gap: theme.number('space-sm'),
        }, props.style]}>
        <OcInlineMarkup source={t(session.definition.title)} />
        <OcProgressBar variant="thin" value={session.index + 1} max={session.definition.steps.length}
          text={t('tutorial.progress', { current: session.index + 1, total: session.definition.steps.length })} />
        <Scroll style={{ flex: 1 }}>
          {session.step.message && <View style={{ gap: theme.number('space-2xs'), marginBottom: theme.number('space-sm') }}>
            <OcInlineMarkup source={t(session.step.message.title)} />
            <OcInlineMarkup source={t(session.step.message.desc)} />
          </View>}
          {session.step.targets.map((target) => (
            <View style={{ gap: theme.number('space-2xs'), marginBottom: theme.number('space-sm') }}>
              <OcInlineMarkup source={t(target.title)} />
              <OcInlineMarkup source={t(target.desc)} />
            </View>
          ))}
          {isMissing && <OcText role="status">{t('tutorial.targetMissing')}</OcText>}
        </Scroll>
        <View style={{ flexDirection: 'row', gap: theme.number('space-sm'), justifyContent: 'flex-end' }}>
          <OcButton onPress={() => props.onExit?.()} label={t(session.step.exitLabel ?? 'tutorial.exit')} />
          {isMissing
            ? <OcButton variant="outline" onPress={() => void measureAll()} label={t('tutorial.retry')} />
            : session.step.manual
              ? <OcButton variant="solid" onPress={complete}
                  label={t(session.step.nextLabel ?? (last ? 'tutorial.finish' : 'tutorial.next'))} />
              : null}
        </View>
      </View>
    </View>
  </Overlay>;
  }
  return <>{getSession() ? render(getSession()!) : null}</>;
}
