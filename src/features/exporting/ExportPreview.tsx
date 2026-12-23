import { computed, effect, linkedSignal, signal, untracked, View } from 'nsh';
import { OcText } from '../../components/base/OcText';
import { OcButton } from '../../components/base/OcButton';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcCardStage } from '../card-rendering/OcCardStage';
import type { OcCardStageProps } from '../card-rendering/OcCardStage';
import { useStageHost } from '../card-rendering/stageHost';
import type { ExportPreviewPage, ExportStudioPorts, ExportPlanSummary } from './exportPorts';
import type { ExportProfile } from './exportTypes';
import { toExportIntent } from './exportModel';

export interface ExportPreviewSource {
  workspace?: OcCardStageProps['workspace'];
  projectRoot?: string;
}

interface Props extends ExportPreviewSource {
  ports: ExportStudioPorts;
  profile: ExportProfile;
  plan: ExportPlanSummary | null;
}

export function pageRange(index: number, count: number, kind: string, spread: boolean) {
  const paired = kind === 'objects' || (kind === 'pdf' && spread);
  const step = paired ? 2 : 1;
  const page = Math.floor(Math.max(0, Math.min(index, count - 1)) / step) * step;
  const end = Math.min(count, page + step);
  const label = kind === 'objects' ? { current: page / 2 + 1, total: Math.ceil(count / 2) }
    : { current: end > page + 1 ? page + 1 + '–' + end : page + 1, total: count };
  return { step, page, end, label };
}

export function pageWheel(select: (direction: number) => void) {
  let delta = 0, lockedUntil = 0;
  return (x: number, y: number, now: number) => {
    if (now < lockedUntil) return;
    delta += Math.abs(y) >= Math.abs(x) ? y : x;
    if (Math.abs(delta) < 40) return;
    const direction = Math.sign(delta);
    delta = 0;
    lockedUntil = now + 180;
    select(direction);
  };
}

function Sheet(props: ExportPreviewSource & { page: ExportPreviewPage; maxWidth: number; maxHeight: number }) {
  const theme = useOcTheme();
  // The Vue renderer uses a 144 dpi image at intrinsic size, shrinking only
  // when the available pane is smaller. Positions are real planner mm.
  const scale = () => Math.min(144 / 25.4, props.maxWidth / props.page.widthMm, props.maxHeight / props.page.heightMm);
  return <View testID="export-sheet" style={{ width: props.page.widthMm * scale(), height: props.page.heightMm * scale(),
    backgroundColor: '#ffffff', boxShadow: theme.token('shadow-md'), overflow: 'hidden', pointerEvents: 'none' }}>
    <Each of={props.page.items}>{item =>
      <View style={{ position: 'absolute', left: item().xMm * scale(), top: item().yMm * scale(),
        width: item().widthMm * scale(), height: item().heightMm * scale(), overflow: 'hidden' }}>
        <useStageHost.Provider value={{ role: 'export' }}>
          <OcCardStage workspace={props.workspace} sessionId={() => item().sessionId} projectRoot={props.projectRoot ?? ''}
            face={() => item().face} instanceId={() => item().instanceId ?? ''} interactiveViewport={false} readOnlyDocument />
        </useStageHost.Provider>
      </View>
    }</Each>
  </View>;
}

export function ExportPreview(props: Props) {
  const theme = useOcTheme();
  const spread = signal(false), size = signal({ width: 0, height: 0 });
  const index = linkedSignal(() => { void props.profile.id; return 0; });
  const sheets = signal<readonly ExportPreviewPage[]>([]);
  const loading = signal(false), error = signal(false);
  const count = () => props.plan?.previewCount ?? 0;
  const kind = () => props.profile.rule.kind;
  const range = computed(() => pageRange(index(), count(), kind(), spread()));
  const select = (direction: number) => {
    const next = range().page + direction * range().step;
    if (next >= 0 && next < count()) index.set(next);
  };
  const wheel = pageWheel(select);
  const issue = () => {
    const result = props.plan, first = result?.issues[0];
    if (first) {
      const key = 'projectExport.validation.' + first.code;
      const message = t(key, { path: first.path ?? '' });
      return message !== key ? message : first.message || first.code;
    }
    if (error() || result?.unavailable || !props.workspace || !props.ports.previewPage) return t('projectExport.validation.preview-failed');
    if (result && !count()) return t('projectExport.validation.empty-plan');
    return '';
  };
  effect(() => {
    const { page, end } = range(), plan = props.plan, profile = props.profile;
    const get = props.ports.previewPage;
    let stale = false;
    const run = async () => {
      if (stale) return;
      error.set(false);
      if (!get || !plan || plan.unavailable || plan.issues.length || !end) { sheets.set([]); loading.set(false); return; }
      loading.set(true);
      try {
        const intent = toExportIntent(profile);
        const result = await Promise.all(Array.from({ length: end - page }, (_, i) => get.call(props.ports, intent, page + i)));
        if (stale) return;
        if (result.some(p => !(p.widthMm > 0 && p.heightMm > 0))) throw new Error('Invalid page dimensions');
        sheets.set(result);
      } catch { if (!stale) { sheets.set([]); error.set(true); } }
      finally { if (!stale) loading.set(false); }
    };
    queueMicrotask(() => untracked(() => { void run(); }));
    return () => { stale = true; };
  });
  const gap = () => theme.number('space-lg');
  const pager = () => count() > (kind() === 'objects' ? 2 : 1);
  return <View testID="export-preview" focusable style={{ flex: 1, minHeight: 0, minWidth: 0, alignItems: 'center' }}
    onKeyDown={e => {
      if (e.isComposing || e.modifiers.alt || e.modifiers.control || e.modifiers.platform) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') select(1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') select(-1);
    }}
    onWheel={e => {
      const factor = e.deltaMode === 'lines' ? 16 : 1;
      wheel(e.delta.x * factor, e.delta.y * factor, Date.now());
    }}>
    <View style={{ flex: 1, minHeight: 0, width: '100%', alignItems: 'center', justifyContent: 'center', gap: gap(),
      flexDirection: 'row', opacity: loading() ? 0.6 : 1 }}
      onLayout={e => size.set(e.bounds.size)}>
      {issue() ? <OcText tone="danger">{issue()}</OcText>
        : !sheets().length ? <OcText tone="muted">{t('projectExport.preparing')}</OcText>
        : <Each of={sheets()}>{sheet => <Sheet page={sheet()} workspace={props.workspace} projectRoot={props.projectRoot}
            maxWidth={Math.max(1, (size().width - (range().step - 1) * gap()) / range().step)}
            maxHeight={Math.max(1, size().height - gap() * 2)} />}</Each>}
    </View>
    {pager() && !issue() && <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center', padding: 3,
      borderRadius: 6, boxShadow: theme.token('shadow-md'), backgroundColor: theme.color('bg-raised') }}>
      {kind() === 'pdf' && <>
        <OcButton size="sm" iconOnly icon="mdiFileOutline" active={!spread()} testID="export-single"
          accessibilityLabel={t('projectExport.preview.single')} onPress={() => spread.set(false)} />
        <OcButton size="sm" iconOnly icon="mdiFileMultipleOutline" active={spread()} testID="export-double"
          accessibilityLabel={t('projectExport.preview.double')} onPress={() => spread.set(true)} />
      </>}
      <OcButton size="sm" iconOnly icon="mdiArrowLeft" disabled={range().page === 0} testID="export-previous"
        accessibilityLabel={t('projectExport.preview.previous')} onPress={() => select(-1)} />
      <OcText testID="export-page-label" numeric>{t('projectExport.preview.page', range().label)}</OcText>
      <OcButton size="sm" iconOnly icon="mdiArrowRight" disabled={range().end >= count()} testID="export-next"
        accessibilityLabel={t('projectExport.preview.next')} onPress={() => select(1)} />
    </View>}
  </View>;
}
