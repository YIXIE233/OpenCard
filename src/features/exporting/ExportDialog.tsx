import { cleanup, effect, Scroll, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcDialog } from '../../components/standard/OcDialog';
import { useOcTheme } from '../../theme/ThemeProvider';
import { localPlanSummary, toExportIntent, validateExportDraft } from './exportModel';
import type {
  ExportJobProgress,
  ExportPlanSummary,
  ExportStudioPorts,
} from './exportPorts';
import { ExportPlanPreview } from './ExportPlanPreview';
import { ExportProfileEditor } from './ExportProfileEditor';
import { ExportProfileManager } from './ExportProfileManager';
import type { ExportProfile } from './exportTypes';
import { createExportProfile } from './exportTypes';
import { t } from '../../foundation/i18n';
import { exportLabel } from './exportMessages';

export interface ExportDialogProps {
  open: boolean;
  ports: ExportStudioPorts;
  documents?: readonly string[];
  activeProfileId?: string;
  onActiveProfileIdChange?: (id: string) => void;
  onRequestClose: () => void;
  onExported?: (jobId: string) => void;
  presentation?: 'dialog' | 'page';
}

function cloneProfile(profile: ExportProfile): ExportProfile {
  return JSON.parse(JSON.stringify(profile)) as ExportProfile;
}

function isTerminal(progress: ExportJobProgress): boolean {
  return progress.phase === 'done' || progress.phase === 'failed'
    || progress.phase === 'cancelled';
}

export function ExportDialog(props: ExportDialogProps) {
  const theme = useOcTheme();
  const profiles = signal<readonly ExportProfile[]>([]);
  const documentsState = signal<readonly string[]>(props.documents ?? []);
  const activeId = signal('');
  const draft = signal<ExportProfile | null>(null);
  const plan = signal<ExportPlanSummary | null>(null);
  const progress = signal<ExportJobProgress | null>(null);
  const jobId = signal<string | null>(null);
  const busy = signal(false);
  const status = signal('');
  let unsubscribe: (() => void) | null = null;
  let planSeq = 0;
  let disposed = false;

  cleanup(() => {
    disposed = true;
    planSeq++;
    unsubscribe?.();
    unsubscribe = null;
  });

  const pickDraft = (list: readonly ExportProfile[], preferred?: string) => {
    const chosen = list.find(item => item.id === preferred) ?? list[0] ?? null;
    plan.set(null);
    progress.set(null);
    activeId.set(chosen?.id ?? '');
    draft.set(chosen ? cloneProfile(chosen) : null);
    if (chosen) props.onActiveProfileIdChange?.(chosen.id);
    return chosen;
  };

  effect(() => {
    if (!props.open) return undefined;
    let cancelled = false;
    const load = async () => {
      const list = await props.ports.listProfiles();
      if (cancelled) return;
      profiles.set(list);
      if (props.documents == null) {
        const docs = await props.ports.listDocuments();
        if (cancelled) return;
        documentsState.set(docs);
      } else {
        documentsState.set(props.documents);
      }
      pickDraft(list, props.activeProfileId);
    };
    load().catch(() => {
      if (!cancelled) status.set(exportLabel('loadFailed'));
    });
    return () => { cancelled = true; };
  });

  effect(() => {
    const current = draft();
    const seq = ++planSeq;
    if (!props.open || !current) return undefined;
    const docs = documentsState();
    const invalid = validateExportDraft(current);
    if (invalid.length) {
      queueMicrotask(() => { if (seq === planSeq) plan.set(localPlanSummary(current, docs)); });
      return;
    }
    props.ports.planPreview(toExportIntent(current))
      .then(summary => { if (seq === planSeq) plan.set(summary); })
      .catch(() => {
        if (seq === planSeq) plan.set(localPlanSummary(current, docs));
      });
    return undefined;
  });

  const reloadProfiles = async (preferred?: string) => {
    const list = await props.ports.listProfiles();
    profiles.set(list);
    pickDraft(list, preferred ?? activeId());
    return list;
  };

  const selectProfile = (id: string) => {
    if (busy()) return;
    const found = profiles().find(item => item.id === id);
    if (!found) return;
    activeId.set(id);
    plan.set(null);
    progress.set(null);
    draft.set(cloneProfile(found));
    props.onActiveProfileIdChange?.(id);
  };

  const createProfile = () => {
    if (busy()) return;
    const id = props.ports.createProfileId();
    const created = createExportProfile(t('projectExport.newProfile'), id);
    props.ports.saveProfile(created)
      .then(() => reloadProfiles(id))
      .then(() => status.set(exportLabel('created')))
      .catch(() => status.set(exportLabel('saveFailed')));
  };

  const saveProfile = () => {
    const current = draft();
    if (!current || busy()) return;
    props.ports.saveProfile(cloneProfile(current))
      .then(() => props.ports.listProfiles())
      .then(list => {
        profiles.set(list);
        status.set(exportLabel('saved'));
      })
      .catch(() => status.set(exportLabel('saveFailed')));
  };

  const deleteProfile = () => {
    const id = activeId();
    if (!id || busy()) return;
    props.ports.deleteProfile(id)
      .then(() => reloadProfiles())
      .then(() => status.set(exportLabel('deleted')))
      .catch(() => status.set(exportLabel('deleteFailed')));
  };

  const canStart = () => !!draft() && !busy() && !!plan() && !plan()?.unavailable && !plan()?.issues.length;
  const startExport = () => {
    const current = draft();
    if (!current || !canStart()) return;
    jobId.set(null);
    busy.set(true);
    progress.set(null);
    status.set('');
    props.ports.startExport(toExportIntent(cloneProfile(current)))
      .then(id => {
        if (disposed) return;
        jobId.set(id);
        unsubscribe?.();
        unsubscribe = props.ports.subscribeProgress(id, next => {
          if (disposed || id !== jobId() || next.jobId !== id || !busy()) return;
          progress.set(next);
          if (next.phase === 'done') props.onExported?.(id);
          if (isTerminal(next)) {
            busy.set(false);
            status.set(exportLabel(next.phase === 'done' ? 'finishedJob' : next.phase === 'cancelled' ? 'cancelledJob' : 'failedJob'));
          }
        });
      })
      .catch(() => {
        busy.set(false);
        status.set(exportLabel('failedJob'));
      });
  };

  const cancelExport = () => {
    const id = jobId();
    if (!id || !busy()) return;
    props.ports.cancelExport(id).catch(() => status.set(exportLabel('cancelFailed')));
  };

  const running = () => busy() && jobId() != null;

  const footer = (
    <View style={{
      flexDirection: 'row', gap: theme.number('space-sm'),
      alignItems: 'center', flexWrap: 'wrap',
    }}>
      {running() ? (
        <OcButton label={exportLabel('cancelJob')} variant="ghost" onPress={cancelExport} />
      ) : null}
      <OcButton testID="close-export" variant="ghost" label={t('app.shell.close')}
        disabled={busy()} onPress={props.onRequestClose} />
      <OcButton
        label={t('projectExport.deleteProfile')}
        variant="ghost"
        disabled={!activeId() || busy()}
        onPress={deleteProfile}
      />
      <OcButton
        label={t('projectExport.saveProfile')} testID="save-profile"
        variant="outline"
        disabled={!draft() || busy()}
        onPress={saveProfile}
      />
      <OcButton
        label={busy() ? t('projectExport.progress.title') : t('projectExport.submit')} testID="start-export"
        variant="solid"
        disabled={!canStart()}
        onPress={startExport}
      />
    </View>
  );

  if (props.presentation === 'page') {
    return <View testID="export-page" style={{ flex: 1, minWidth: 0, minHeight: 0,
      backgroundColor: theme.color('bg-base') }}>
      <View style={{ height: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16,
        borderBottomWidth: 1, borderColor: theme.color('border-default'), backgroundColor: theme.color('bg-raised') }}>
        <OcText bold style={{ flex: 1 }}>{exportLabel('title')}</OcText>
        <OcButton size="sm" iconOnly icon="mdiClose" testID="close-export-page"
          accessibilityLabel={t('app.shell.close')} disabled={busy()} onPress={props.onRequestClose} />
      </View>
      <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
        <View style={{ width: 260, minHeight: 0, padding: theme.number('space-sm'),
          borderRightWidth: 1, borderColor: theme.color('border-default') }}>
          <ExportProfileManager profiles={profiles()} activeId={activeId()} disabled={busy()}
            onSelect={selectProfile} onCreate={createProfile} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: theme.number('space-sm'), padding: theme.number('space-md') }}>
          {status() ? <OcText testID="export-status" size="sm" tone="muted">{status()}</OcText> : null}
          <ExportPlanPreview plan={plan()} progress={progress()} />
        </View>
        <Scroll style={{ width: 360, minHeight: 0, padding: theme.number('space-sm'),
          borderLeftWidth: 1, borderColor: theme.color('border-default') }}>
          {draft() && !busy() ? <ExportProfileEditor profile={draft()!} documents={documentsState()}
            disabled={busy()} onChange={next => { plan.set(null); progress.set(null); draft.set(next); }} />
            : <OcText size="sm" tone="muted">{t('projectExport.noProfiles')}</OcText>}
        </Scroll>
      </View>
      <View style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: theme.number('space-sm'),
        borderTopWidth: 1, borderColor: theme.color('border-default') }}>{footer}</View>
    </View>;
  }

  return (
    <OcDialog
      open={props.open}
      title={exportLabel('title')}
      size="lg"
      dismissible={!busy()}
      footer={footer}
      onRequestClose={() => props.onRequestClose()}
    >
      <View style={{ gap: theme.number('space-md'), minWidth: 0 }}>
        <ExportProfileManager
          profiles={profiles()}
          activeId={activeId()}
          disabled={busy()}
          onSelect={selectProfile}
          onCreate={createProfile}
        />
        {status() ? (
          <OcText testID="export-status" size="sm" tone="muted">{status()}</OcText>
        ) : null}
        <ExportPlanPreview plan={plan()} progress={progress()} />
        {draft() && !busy() ? (
          <ExportProfileEditor
            profile={draft()!}
            documents={documentsState()}
            disabled={busy()}
            onChange={next => { plan.set(null); progress.set(null); draft.set(next); }}
          />
        ) : (
          !busy() ? <OcText size="sm" tone="muted">{t('projectExport.noProfiles')}</OcText> : null
        )}
      </View>
    </OcDialog>
  );
}

export function ExportPage(props: Omit<ExportDialogProps, 'presentation'>) {
  return <ExportDialog {...props} presentation="page" />;
}
