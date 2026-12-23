import { computed, effect, linkedSignal, signal, View } from 'nsh';
import type { ViewProps } from 'nsh';
import { t } from '../../foundation/i18n';
import { ProjectRegistryRepairEditor } from './ProjectRegistryRepairEditor';
import { OcText } from '../base/OcText';
import type { OcActionDefinition } from '../standard/actionTypes';
import {
  findProjectIconKeyConflicts,
  parseProjectIconRegistryText,
  projectIconKeyConflictsToIssues,
  serializeProjectIconRegistry,
} from './ProjectIconModel';
import type {
  ProjectIconFilePort,
  ProjectIconIntent,
  ProjectIconIssue,
  ProjectIconNavigationToken,
  ProjectIconRegistrationRequest,
  ProjectIconRegistryPort,
  ProjectIconRegistrySessionPort,
  ProjectIconSeries,
} from './ProjectIconModel';
import { ProjectIconRegistrationDialog } from './ProjectIconRegistrationDialog';
import { ProjectIconRegistryWorkbench } from './ProjectIconRegistryWorkbench';

export const PROJECT_ICON_CREATE_COLLECTION_ACTION_KEY = 'project-icon-registry.create-collection';
export const PROJECT_ICON_DIRECTORY = '.opencard/icons';

export interface ProjectIconRegistryFileEditorProps {
  session: ProjectIconRegistrySessionPort;
  registryPort: ProjectIconRegistryPort;
  /** Host file pickers, forwarded to the registration dialog. */
  filePort: ProjectIconFilePort;
  testID?: string;
  style?: ViewProps['style'];
  onIntent?: (intent: ProjectIconIntent) => void;
  onCanSaveChange?: (canSave: boolean) => void;
  onIssueSnapshot?: (issues: readonly ProjectIconIssue[]) => void;
}

export function ProjectIconRegistryFileEditor(props: ProjectIconRegistryFileEditorProps) {
  const port = props.registryPort;
  const rawDraft = linkedSignal(() => props.session.content);
  const importBusy = signal(false);
  const progressText = signal('');
  const localError = signal('');
  const registrationOpen = signal(false);
  const targetSeriesKey = signal<string | null>(null);
  const navigationRequest = signal<ProjectIconNavigationToken | null>(null);
  let lastCanSave: boolean | null = null;
  let lastIssuesJson = '';

  const emit = (intent: ProjectIconIntent) => props.onIntent?.(intent);
  const registry = computed(() => props.session.readRegistry
    ? props.session.readRegistry() : parseProjectIconRegistryText(props.session.content));
  const seriesList = () => registry()?.iconSeries ?? [];

  effect(() => {
    const doc = registry();
    const conflicts = doc ? findProjectIconKeyConflicts(doc.iconSeries ?? []) : [];
    const canSave = doc !== null && conflicts.length === 0;
    if (canSave !== lastCanSave) {
      lastCanSave = canSave;
      queueMicrotask(() => {
        props.onCanSaveChange?.(canSave);
        emit({ type: 'can-save-changed', canSave });
      });
    }
    const issues = doc ? projectIconKeyConflictsToIssues(doc.iconSeries ?? [], conflicts, {
      seriesLocation: name => t('projectConfig.icons.seriesKeyLocation', { series: name }),
      iconLocation: (series, icon) => t('projectConfig.icons.iconKeyLocation', { icon, series }),
      seriesIssue: key => t('projectConfig.icons.duplicateSeriesKeyIssue', { key }),
      iconIssue: key => t('projectConfig.icons.duplicateIconKeyIssue', { key }),
    }) : [];
    const json = JSON.stringify(issues);
    if (json !== lastIssuesJson) {
      lastIssuesJson = json;
      props.onIssueSnapshot?.(issues);
    }
  });

  const commitSeriesList = (next: readonly ProjectIconSeries[]) => {
    if (props.session.updateSeries) return props.session.updateSeries(next);
    const text = serializeProjectIconRegistry(
      next.length > 0 ? { iconSeries: next } : {});
    if (!parseProjectIconRegistryText(text)) throw new Error('Invalid project icon registry');
    props.session.updateContent(text);
  };

  const targetSeries = (): ProjectIconSeries | undefined => {
    const key = targetSeriesKey();
    if (!key) return undefined;
    return seriesList().find(s => s.key.toLocaleLowerCase() === key.toLocaleLowerCase());
  };

  const execute = async (work: () => Promise<void>) => {
    if (importBusy()) return;
    importBusy.set(true);
    localError.set('');
    try {
      await work();
    } catch (error) {
      localError.set(error instanceof Error ? error.message : String(error));
    } finally {
      importBusy.set(false);
      progressText.set('');
    }
  };
  const registerIconSet = (request: ProjectIconRegistrationRequest) => execute(async () => {
    registrationOpen.set(false);
    const append = targetSeriesKey() !== null;
    if (append && targetSeries()?.key !== request.key) throw new Error('Icon set no longer available');
    const title = t(append ? 'projectConfig.icons.addingIcons' : 'projectConfig.icons.creatingSet', { name: request.name });
    const token = await port.register(request, append, (completed, total) => {
      progressText.set(title + ' · ' + completed + '/' + total);
      emit({ type: 'import-progress', completed, total, title });
    });
    navigationRequest.set(token);
  });
  const openRegistration = (seriesKey: string | null) => {
    targetSeriesKey.set(seriesKey);
    registrationOpen.set(true);
    if (!seriesKey) emit({ type: 'create-collection-requested' });
  };

  const leadingActions = (): OcActionDefinition[] => props.session.singleSet ? [] : [{
    key: PROJECT_ICON_CREATE_COLLECTION_ACTION_KEY,
    icon: 'mdiFolderPlusOutline',
    title: t('projectConfig.icons.createCollection'),
    disabled: !registry() || importBusy(),
  }];

  const saveRepair = () => execute(async () => {
    props.session.updateContent(rawDraft());
    await props.session.save();
  });

  return (
    <View testID={props.testID} onKeyDown={event => {
      if (registry() && event.key.toLowerCase() === 's' && (event.modifiers.control || event.modifiers.platform)) {
        void execute(() => props.session.save());
      }
    }}
      style={[{ flex: 1, minHeight: 0 }, props.style]}>
      {progressText() ? (
        <OcText testID="project-icon-import-progress" tone="muted" size="sm">
          {progressText()}
        </OcText>
      ) : null}
      {localError() ? (
        <OcText testID="project-icon-import-error" tone="danger" size="sm">{localError()}</OcText>
      ) : null}
      {registry() ? (
        <ProjectIconRegistryWorkbench
          series={seriesList()}
          entries={port.catalogEntries(seriesList())}
          resolveAssetSrc={source => port.resolveAssetSrc(source)}
          importBusy={importBusy()}
          leadingActions={leadingActions()}
          navigationRequest={navigationRequest()}
          onUpdateSeries={list => commitSeriesList(list)}
          onRemoveSeries={props.session.singleSet ? undefined : key => execute(() => port.confirmAndRemoveSeries(key))}
          onAddIcons={key => openRegistration(key)}
          onLeadingAction={key => {
            if (key === PROJECT_ICON_CREATE_COLLECTION_ACTION_KEY) openRegistration(null);
          }}
          onIntent={emit} />
      ) : (
        <ProjectRegistryRepairEditor heading={t('iconRegistry.invalid')} description={t('iconRegistry.repairDescription')}
          value={rawDraft()} onChange={rawDraft.set} testID="project-icon-repair-input"
          saveLabel={t('projectConfig.icons.save')} disabled={importBusy()} onSave={saveRepair} />
      )}
      <ProjectIconRegistrationDialog
        open={registrationOpen()}
        filePort={props.filePort}
        series={seriesList()}
        targetSeries={targetSeries()}
        defaultOpenPath={port.resolveProjectPath(PROJECT_ICON_DIRECTORY)}
        onClose={() => registrationOpen.set(false)}
        onSubmit={request => { registerIconSet(request).catch(() => undefined); }} />
    </View>
  );
}
