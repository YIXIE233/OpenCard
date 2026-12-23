import { computed, linkedSignal, Scroll, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcIcon } from '../../components/base/OcIcon';
import { OcText } from '../../components/base/OcText';
import { OcResizeHandle } from '../../components/standard/OcResizeHandle';
import { OcProgressBar } from '../../components/standard/OcProgressBar';
import { useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import { DotGrid } from '../card-rendering/DotGrid';
import type { ExportProfile } from './exportTypes';
import type { ExportJobProgress, ExportPlanSummary, ExportStudioPorts } from './exportPorts';
import { ExportPreview } from './ExportPreview';
import type { ExportPreviewSource } from './ExportPreview';
import { ExportPlanPreview } from './ExportPlanPreview';
import { ExportProfileSummary } from './ExportProfileSummary';
import { ExportProfileEditor } from './ExportProfileEditor';
import { exportLabel } from './exportMessages';

interface Props extends ExportPreviewSource {
  ports: ExportStudioPorts;
  profiles: readonly ExportProfile[];
  profile: ExportProfile | null;
  plan: ExportPlanSummary | null;
  documents: readonly string[];
  progress: ExportJobProgress | null;
  status: string;
  busy: boolean;
  running: boolean;
  canStart: boolean;
  create(): void;
  duplicate(profile: ExportProfile): void;
  remove(id: string): void;
  select(id: string): void;
  update(profile: ExportProfile): void;
  save(done: (ok: boolean) => void): void;
  start(): void;
  stop(): void;
  close(): void;
}
const msg = (key: string) => t('projectExport.' + key);
const icons = { images: 'mdiImageOutline', objects: 'mdiCubeOutline', pdf: 'mdiFilePdfBox' };

export function ExportPageLayout(props: Props) {
  const theme = useOcTheme();
  const busy = () => props.busy;
  const size = signal({ width: 0, height: 0 });
  const panel = signal(280), expanded = signal(true), saving = signal(false);
  const active = computed(() => props.profile?.id);
  const editing = linkedSignal(() => { active(); return false; });
  const locked = () => busy() || saving();
  const endEdit = () => {
    if (locked()) return;
    props.select(props.profile!.id);
    editing.set(false);
  };
  const save = () => {
    if (locked()) return;
    saving.set(true);
    props.save(ok => { saving.set(false); if (ok) editing.set(false); });
  };
  const sidebar = () => <View style={{ width: 292, padding: 8, minHeight: 0, gap: 4 }}>
    <OcButton testID="export-new" size="sm" variant="ghost" icon="mdiPlus" label={msg('newProfile')}
      style={{ alignSelf: 'flex-start' }} disabled={locked()} onPress={props.create} />
    <View role="button" focusable onPress={() => expanded.set(!expanded())}
      style={{ height: 24, paddingLeft: 6, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <OcText>{msg('profiles')}</OcText><OcIcon name={expanded() ? 'mdiChevronDown' : 'mdiChevronRight'} size={13} />
    </View>
    {expanded() && <Scroll style={{ flex: 1, minHeight: 0 }}>
      <Each of={props.profiles} key={p => p.id}>{p =>
        <View testID={'export-profile:' + p().id} style={{ flexDirection: 'row', alignItems: 'center', height: 28, paddingHorizontal: 4,
          borderRadius: 6, backgroundColor: p().id === props.profile?.id ? theme.color('bg-accent-subtle') : 'transparent' }}>
          <View role="button" focusable disabled={locked()} onPress={() => props.select(p().id)}
            style={{ flex: 1, flexDirection: 'row', height: 28, alignItems: 'center', gap: 6, paddingLeft: 4 }}>
            <OcIcon name={icons[p().rule.kind]} size={16} /><OcText truncate style={{ flex: 1 }}>{p().name}</OcText>
          </View>
          {p().id === props.profile?.id && <>
            <OcButton size="sm" iconOnly icon="mdiContentCopy" disabled={locked()} testID="export-duplicate"
              accessibilityLabel={msg('duplicateProfile')} onPress={() => props.duplicate(p())} />
            {props.ports.revealProfile && <OcButton size="sm" iconOnly icon="mdiFolderOpenOutline"
              accessibilityLabel={msg('revealProfile')} testID="export-reveal" onPress={() => props.ports.revealProfile?.(p().id)} />}
            <OcButton size="sm" iconOnly icon="mdiTrashCanOutline" iconTone="danger" disabled={locked()} testID="export-delete"
              accessibilityLabel={msg('deleteProfile')} onPress={() => props.remove(p().id)} />
          </>}
        </View>
      }</Each>
    </Scroll>}
  </View>;
  const inspector = () => <View testID="export-inspector" style={{ width: panel(), borderRadius: 7, minHeight: 0,
    borderWidth: 1, borderColor: theme.color('border-default'), backgroundColor: theme.color('bg-surface'),
    boxShadow: theme.token('shadow-lg') }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', height: 29, paddingHorizontal: 8, gap: 2,
      borderBottomWidth: 1, borderColor: theme.color('border-default') }}>
      <OcText style={{ flex: 1 }}>{msg('inspectorTitle')}</OcText>
      {editing() ? <>
        <OcButton size="sm" iconOnly icon="mdiClose" iconTone="danger" disabled={locked()} testID="export-discard"
          accessibilityLabel={msg('cancelEdit')} onPress={endEdit} />
        <OcButton size="sm" iconOnly icon="mdiCheck" iconTone="success" disabled={locked()} testID="save-profile"
          accessibilityLabel={msg('saveProfile')} onPress={save} />
      </> : <OcButton size="sm" iconOnly icon="mdiPencilOutline" testID="export-edit" disabled={locked()}
        accessibilityLabel={msg('editProfile')} onPress={() => editing.set(true)} />}
    </View>
    <Scroll style={{ flex: 1, minHeight: 0, padding: 8 }}>
      {editing() ? <ExportProfileEditor profile={props.profile!} documents={props.documents} disabled={locked()} onChange={props.update} />
        : <ExportProfileSummary profile={props.profile!} documents={props.documents} />}
    </Scroll>
    <View style={{ padding: 8, gap: 5 }}>
      {!!props.status && <OcText size="sm" tone="muted" testID="export-status">{props.status}</OcText>}
      {props.progress && busy() && <OcProgressBar value={props.progress.current} max={Math.max(1, props.progress.total)}
        text={props.progress.current + ' / ' + props.progress.total} />}
      {props.running ? <OcButton label={exportLabel('cancelJob')} icon="mdiClose" testID="cancel-export" onPress={props.stop} />
        : <OcButton label={msg(busy() ? 'preparing' : 'submit')} size="lg" testID="start-export" variant="solid"
            icon="mdiExport" disabled={locked() || !props.canStart} onPress={props.start} />}
    </View>
  </View>;
  return <View testID="export-page" style={{ flexDirection: 'row', flex: 1, minWidth: 0, minHeight: 0,
    backgroundColor: theme.color('bg-base') }}>
    {sidebar()}
    <View style={{ flex: 1, minWidth: 0, minHeight: 0, backgroundColor: theme.color('bg-raised'), borderRadius: 12 }}>
      <View style={{ height: 32, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 6 }}>
        <OcIcon name="mdiPrinter" size={16} />
        <View style={{ width: 2, height: 10, backgroundColor: theme.color('accent') }} />
        <OcText truncate style={{ flex: 1 }}>{props.profile?.name || exportLabel('title')}</OcText>
        <OcButton size="sm" iconOnly icon="mdiExitToApp" disabled={locked()} testID="close-export-page"
          accessibilityLabel={t('app.shell.close')} onPress={props.close} />
      </View>
      <View onLayout={e => size.set(e.bounds.size)} style={{ flexDirection: 'row', flex: 1, minHeight: 0,
        overflow: 'hidden', borderRadius: 12, backgroundColor: theme.color('bg-base') }}>
        <DotGrid testID="export-grid" size={size()} spacing={5} />
        {props.profile ? <>
          <View style={{ flex: 1, minHeight: 0, minWidth: 0, paddingBottom: 6 }}>
            {props.workspace && props.ports.previewPage
              ? <ExportPreview profile={props.profile} plan={props.plan} ports={props.ports}
                  workspace={props.workspace} projectRoot={props.projectRoot} />
              : <Scroll style={{ flex: 1, padding: 16 }}><ExportPlanPreview plan={props.plan} progress={props.progress} /></Scroll>}
          </View>
          <OcResizeHandle orientation="vertical" direction="reverse" minimum={260}
            maximum={Math.max(280, Math.min(520, size().width - 220))}
            label={msg('inspectorTitle')} value={panel()} onUpdateValue={panel.set} style={{ width: 6 }} />
          <View style={{ marginVertical: 6, marginRight: 6, flexDirection: 'row' }}>{inspector()}</View>
        </> : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <OcText tone="muted">{props.status || msg('noProfiles')}</OcText>
        </View>}
      </View>
    </View>
  </View>;
}
