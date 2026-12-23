import { mount, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { ExportDialog } from './ExportDialog';
import { applyRuleKind, facesOf, matchExportDocuments } from './exportModel';
import type {
  ExportIntent,
  ExportJobProgress,
  ExportPlanSummary,
  ExportStudioPorts,
} from './exportPorts';
import type { ExportProfile } from './exportTypes';
import { createExportProfile } from './exportTypes';

const TEST_DOCUMENTS = ['cards/hero.ocdocument', 'cards/item.ocdocument'];

function seedProfiles(): ExportProfile[] {
  const weekly = createExportProfile('Weekly images', 'profile-weekly');
  weekly.documents = [...TEST_DOCUMENTS];
  const printBase = createExportProfile('Print PDF', 'profile-print');
  printBase.documents = [...TEST_DOCUMENTS];
  const printPdf = applyRuleKind(printBase, 'pdf');
  return [weekly, printPdf];
}

function planFor(intent: ExportIntent): ExportPlanSummary {
  const matched = matchExportDocuments(intent.documents, TEST_DOCUMENTS);
  const faceCount = intent.kind === 'objects' ? 2 : facesOf(intent.faces).length;
  const fileCount = matched.length * faceCount;
  return {
    documentCount: matched.length,
    cardCount: matched.length,
    fileCount,
    pageCount: intent.kind === 'pdf' ? Math.max(1, fileCount) : fileCount,
    dpi: intent.dpi,
    outputPath: intent.output.directory,
    samplePaths: matched.slice(0, 3)
      .map(path => intent.output.directory + '/' + path),
    issues: [],
  };
}

export function ExportStudioTestApp() {
  const open = signal(false);
  const log = signal('');
  let stored = seedProfiles();
  let counter = 0;
  let handler: ((progress: ExportJobProgress) => void) | null = null;

  const ports: ExportStudioPorts = {
    listDocuments: async () => [...TEST_DOCUMENTS],
    listProfiles: async () => stored.map(item => ({ ...item })),
    createProfileId: () => {
      counter += 1;
      return 'profile-new-' + counter;
    },
    saveProfile: async profile => {
      stored = [...stored.filter(item => item.id !== profile.id), { ...profile }];
      log.set('save:' + profile.id);
    },
    deleteProfile: async id => {
      stored = stored.filter(item => item.id !== id);
      log.set('delete:' + id);
    },
    planPreview: async intent => planFor(intent),
    startExport: async () => 'job-1',
    cancelExport: async () => {
      handler?.({
        jobId: 'job-1', phase: 'cancelled', current: 1, total: 4,
      });
    },
    subscribeProgress: (jobId, next) => {
      handler = next;
      next({ jobId, phase: 'rendering', current: 1, total: 4 });
      return () => { if (handler === next) handler = null; };
    },
  };

  return (
    <ThemeProvider>
      <View style={{ padding: 16, gap: 8 }}>
        <OcButton label="Open export" onPress={() => open.set(true)} />
        <OcText testID="port-log">{log()}</OcText>
        <ExportDialog
          open={open()}
          ports={ports}
          onRequestClose={() => open.set(false)}
        />
      </View>
    </ThemeProvider>
  );
}

import { setLocale } from '../../foundation/i18n';
setLocale('en-US');
mount(ExportStudioTestApp);
