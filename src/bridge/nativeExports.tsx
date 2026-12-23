import { signal } from 'nsh';
import { OpenCardNative } from 'opencard-native';
import { ExportPage } from '../features/exporting/ExportDialog';
import type { ExportIntent, ExportJobProgress, ExportPreviewPage, ExportStudioPorts } from '../features/exporting/exportPorts';
import { parseExportProfile, serializeExportProfile } from '../features/exporting/exportTypes';
import type { ExportProfile } from '../features/exporting/exportTypes';
import type { ShellController } from '../features/shell/controller';
import type { Sessions } from './sessions';
import { entries, join, paths, tabFor } from './nativeFiles';
import { t } from '../foundation/i18n';

function asProfile(intent: ExportIntent) {
  const { profileId, profileName, documents, selection, output, errorPolicy, watermark, ...rule } = intent;
  return { id: profileId, name: profileName, documents, selection, output, errorPolicy, watermark, rule };
}

export function nativeExports(docs: Sessions, shell: () => ShellController, temporary = false) {
  const { ws, root } = docs;
  const worker = OpenCardNative.createExport();
  const selected = signal('');
  const active = signal<ExportJobProgress | null>(null);
  const profiles = () => join(root(), '.opencard/exports');
  const listeners = new Map<string, (value: ExportJobProgress) => void>();
  let current: Promise<void> | undefined;
  let resultPath = '';
  let disposed = false;
  const publish = (value: ExportJobProgress) => {
    if (disposed) return;
    active.set(value);
    listeners.get(value.jobId)?.(value);
  };
  function prepare(intent: ExportIntent) {
    const files = intent.documents.some(p => p.includes('*')) ? paths(ws, root()).filter(p => p.endsWith('.ocdocument'))
      : intent.documents;
    for (const path of files) docs.get(tabFor(root(), path));
    return JSON.stringify(asProfile(intent));
  }
  const ports: ExportStudioPorts = {
    async listDocuments() { return paths(ws, root()).filter(p => p.endsWith('.ocdocument')); },
    async listProfiles() {
      return entries(ws, profiles()).filter(p => p.name.endsWith('.json')).map(p => {
        const id = p.name.slice(0, -5);
        return parseExportProfile(JSON.parse(ws.readExport(id)), id);
      });
    },
    createProfileId: () => 'export-' + Date.now(),
    revealProfile(id) {
      if (/^[\w.-]+$/.test(id)) ws.revealPath(join(profiles(), id + '.json'));
    },
    async previewPage(intent, index) {
      const page = JSON.parse(ws.exportPreviewPage(prepare(intent), index));
      type Item = Omit<ExportPreviewPage['items'][number], 'sessionId'> & { source: string };
      const items = page.items.map(({ source, ...placement }: Item) =>
        ({ ...placement, sessionId: docs.get(tabFor(root(), source)).id }));
      return { widthMm: page.widthMm, heightMm: page.heightMm, items };
    },
    async saveProfile(profile: ExportProfile) {
      ws.fileAction('mkdir', profiles(), '');
      ws.writeExport(profile.id, serializeExportProfile(profile));
    },
    async deleteProfile(id) {
      if (!/^[\w.-]+$/.test(id)) throw new Error('Invalid profile');
      const file = join(profiles(), id + '.json');
      if (ws.fileKind(file)) ws.trashPath(file);
      if (id === selected()) selected.set('');
    },
    async planPreview(intent) { return { ...JSON.parse(ws.exportPlan(prepare(intent))), dpi: intent.dpi }; },
    async startExport(intent) {
      if (current) throw new Error('An export is already running');
      const profile = prepare(intent);
      const plan = JSON.parse(ws.exportPlan(profile));
      const jobId = 'export-' + Date.now();
      const project = root();
      resultPath = intent.kind === 'pdf' ? plan.samplePaths[0] : '';
      publish({ jobId, phase: 'queued', current: 0, total: plan.cardCount });
      const dictionary = ws.dictionaryValues(shell().store.state().settings.language);
      current = worker.run(ws, '', jobId, profile, '{}', dictionary).then(raw => {
        const r = JSON.parse(raw);
        if (!disposed && !r.cancelled && intent.output.openFolder && !temporary) ws.openPath(plan.outputPath);
        if (project !== root()) resultPath = '';
        publish({ jobId, phase: r.cancelled ? 'cancelled' : 'done', current: r.completed, total: r.total });
      }).catch(error => {
        publish({ jobId, phase: 'failed', message: String(error), current: 0, total: plan.cardCount });
        if (!disposed) shell().fail(error);
      }).finally(() => { current = undefined; });
      return jobId;
    },
    async cancelExport(id) { if (id === active()?.jobId) worker.cancel(); },
    subscribeProgress(id, fn) {
      listeners.set(id, fn);
      const value = active();
      if (value?.jobId === id) fn(value);
      return () => listeners.delete(id);
    },
  };
  function Page() {
    return <ExportPage open projectRoot={root()} workspace={ws} ports={ports}
      activeProfileId={selected()} onActiveProfileIdChange={id => selected.set(id)}
      onRequestClose={() => shell().command('workbench')} onExported={() => {
        if (resultPath) void shell().openFile(resultPath);
      }} />;
  }
  return {
    Page, selected, ports,
    progress(jobId: string, completed: string, total: string) {
      if (current && jobId === active()?.jobId) publish({ jobId, phase: 'rendering', current: +completed, total: +total });
    },
    tasks() {
      const job = active();
      if (!job || !['queued', 'rendering'].includes(job.phase)) return [];
      return [{ key: job.jobId, title: t('projectExport.submit'), progress: job.current / Math.max(1, job.total),
        cancel: () => worker.cancel() }];
    },
    async dispose() { disposed = true; worker.cancel(); await current; worker.dispose(); },
  };
}
