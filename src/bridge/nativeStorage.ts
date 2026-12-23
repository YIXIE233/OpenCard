import { normalizeAppState, record } from '../features/app-state';
import type { AppState, StatePersistence } from '../features/app-state';
import type { FeedbackReceiptPersistence } from '../features/feedback/feedbackReceipts';
import { OPEN_CARD_VERSION } from '../features/settings/releaseNotes';
import { joinWorkspacePath } from '../features/workspace/workspacePaths';

interface StoreHost {
  appStorageLoad(path: string, key: string): string;
  appStorageSave(path: string, key: string, value: string): void;
}

type Key = 'app-settings' | 'app-state' | 'update-state' | 'feedback-receipts';

/** Convert the UI projection to the original AppSettings v1 document, not a second flat store. */
function settingsDocument({ settings: s, seenTutorials }: AppState) {
  return {
    version: 1,
    tutorials: { seen: seenTutorials },
    identity: { publisherKey: s.publisherKey },
    versionControl: {
      committerName: s.committerName, committerEmail: s.committerEmail, createInitialCommit: s.createInitialCommit,
    },
    appearance: {
      theme: s.theme, locale: s.language, glassIntensity: s.glassIntensity, baseFontSize: s.baseFontSize,
      phaseImageSpeed: s.phaseImageSpeed, transitionSpeed: s.speed, micaBackground: s.backdrop, themes: s.themes,
    },
    shell: {
      titleBarNoticeHistoryLimit: s.titleBarNoticeHistoryLimit, tipsEnabled: s.tipsEnabled,
      tipsIntervalMinutes: s.tipsIntervalMinutes, dragHints: s.dragHints,
    },
    updates: { showReleaseNotesAfterUpdate: s.showReleaseNotesAfterUpdate },
    exporting: { openCdeWorkbookAfterExport: s.openCdeWorkbookAfterExport },
    cache: { packageLimitGb: s.cachePackageLimitGb, networkLimitGb: s.cacheNetworkLimitGb },
    rendering: { customBlockMaxDepth: s.customBlockMaxDepth, customBlockMaxNodes: s.customBlockMaxNodes },
    workspace: {
      autoSave: s.autoSave, autoSaveIntervalSeconds: s.autoSaveIntervalSeconds,
      structureTreeSelectionBehavior: s.structureTreeSelectionBehavior, structureTreeScrollToSelection: s.structureTreeScrollToSelection,
      dataTableFieldMenuMode: s.dataTableFieldMenuMode, hideDotFiles: s.hideDotFiles, showWelcomeBackground: s.showWelcomeBackground,
      showSelectionPositionOnMove: s.showSelectionPositionOnMove, showSelectionSizeOnResize: s.showSelectionSizeOnResize,
      alignmentSnappingEnabledByDefault: s.alignmentSnappingEnabledByDefault, historyEntryLimit: s.historyEntryLimit,
      cdeDotGridSpacingMm: s.cdeDotGridSpacingMm,
    },
    network: { mode: s.networkMode, allowedHosts: s.allowedHosts },
    reopenLastProject: s.reopenLastProject,
  };
}

function stateDocument({ layout, projects, windowState, dismissedTips }: AppState) {
  return { layout, projects, windowState, dismissedTips };
}

function releaseState(raw: unknown, body: string) {
  const stored = record(raw);
  const current = record(stored.current);
  const pending = record(stored.pending);
  const matches = (item: typeof current) => item.version === OPEN_CARD_VERSION && typeof item.body === 'string';
  const promote = matches(pending);
  const source = promote ? pending : matches(current) ? current : {};
  return {
    current: {
      version: OPEN_CARD_VERSION,
      body: typeof source.body === 'string' && source.body || body,
      publishedAt: typeof source.publishedAt === 'string' ? source.publishedAt : null,
      seenAt: !promote && typeof source.seenAt === 'string' ? source.seenAt : null,
    },
    pending: promote ? null : stored.pending ?? null,
  };
}

export function nativeStorage(ws: StoreHost, home: string, notes: string, temporary: boolean) {
  const path = (key: Key) => joinWorkspacePath(home, (key === 'app-settings' ? 'settings' : key) + '.json');
  const read = (key: Key): unknown => JSON.parse(ws.appStorageLoad(path(key), key)).value;
  const write = (key: Key, json: string) => ws.appStorageSave(path(key), key, json);
  const feedback: FeedbackReceiptPersistence = {
    async load() { return read('feedback-receipts') ?? { schemaVersion: 1, records: [] }; },
    async save(value) { write('feedback-receipts', JSON.stringify(value)); },
  };
  let lastSettings: string | undefined;
  let lastState: string | undefined;
  let release = releaseState(null, notes);
  let updateReadable = false;
  function saveRelease(next: typeof release) {
    release = next;
    if (temporary || !updateReadable) return;
    try { write('update-state', JSON.stringify(next)); }
    catch (error) { console.warn('Failed to store release notes:', String(error)); }
  }
  const persistence: StatePersistence = {
    async load() {
      lastState = lastSettings = undefined;
      const app = record(read('app-state'));
      const raw = record(read('app-settings') ?? app.settings);
      let update: unknown;
      updateReadable = false;
      try { update = read('update-state'); updateReadable = true; }
      catch (error) { console.warn('Failed to load release notes:', String(error)); }
      release = releaseState(update, notes);
      const seen = release.current.seenAt !== null || temporary;
      const state = normalizeAppState({
        ...app,
        seenTutorials: record(raw.tutorials).seen ?? app.seenTutorials,
        settings: {
          ...(temporary && !Object.keys(raw).length ? { theme: 'dark', language: 'zh-CN' } : {}), ...raw,
          seenReleaseNotesVersion: seen ? OPEN_CARD_VERSION : '',
        },
      });
      const stored = record(update);
      const { version, body, publishedAt, seenAt } = record(stored.current);
      if (!temporary && (version !== OPEN_CARD_VERSION || body !== release.current.body
        || publishedAt !== release.current.publishedAt || seenAt !== release.current.seenAt || stored.pending !== release.pending)) {
        saveRelease(release);
      }
      const publisher = raw.publisherKey ?? record(raw.identity).publisherKey;
      lastSettings = JSON.stringify(settingsDocument(state));
      if (!temporary && !publisher) {
        try { write('app-settings', lastSettings); }
        catch (error) { lastSettings = undefined; throw error; }
      }
      lastState = JSON.stringify(stateDocument(state));
      return state;
    },
    async save(snapshot) {
      // The shell can still dispatch resize events after a failed startup read.
      // Never let its fallback state overwrite an unreadable store or the other valid file.
      if (lastSettings === undefined || lastState === undefined) throw new Error('OpenCard storage was not loaded');
      const settings = JSON.stringify(settingsDocument(snapshot));
      if (settings !== lastSettings) {
        write('app-settings', settings);
        lastSettings = settings;
      }
      const state = JSON.stringify(stateDocument(snapshot));
      if (state !== lastState) {
        write('app-state', state);
        lastState = state;
      }
      if (!temporary && snapshot.settings.seenReleaseNotesVersion === OPEN_CARD_VERSION && release.current.seenAt === null) {
        const current = { ...release.current, seenAt: new Date().toISOString() };
        saveRelease({ ...release, current });
      }
    },
  };
  return { persistence, feedback, releaseNotes: () => release.current.body, update: () => record(read('update-state')) };
}
