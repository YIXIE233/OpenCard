import { mount, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { FeedbackBadge } from './FeedbackBadge';
import { FeedbackDialog } from './FeedbackDialog';
import type { FeedbackPage } from './feedback';
import {
  countUnreadReceipts,
  createFeedbackReceiptStore,
  MemoryFeedbackReceiptPersistence,
} from './feedbackReceipts';
import type { FeedbackReceiptRecord } from './feedbackReceipts';

const seeded: FeedbackReceiptRecord[] = [
  {
    reportId: 'seed-answered',
    receiptToken: 'tok-seed',
    kind: 'suggestion',
    summary: 'Make dark mode darker',
    submittedAt: '2026-01-01T08:00:00.000Z',
    status: 'answered',
    updatedAt: '2026-01-02T08:00:00.000Z',
    officialResponse: {
      text: 'Thanks, this is planned for the next release.',
      updatedAt: '2026-01-02T09:00:00.000Z',
    },
  },
  {
    reportId: 'seed-received',
    receiptToken: 'tok-seed-2',
    kind: 'bug',
    summary: 'Crash on save',
    submittedAt: '2026-01-03T08:00:00.000Z',
    status: 'received',
    updatedAt: '2026-01-03T08:00:00.000Z',
  },
];

const testStore = createFeedbackReceiptStore(
  new MemoryFeedbackReceiptPersistence({ schemaVersion: 1, records: seeded }),
);

function FeedbackTestApp() {
  const dialogOpen = signal(false);
  const page = signal<FeedbackPage>('submit');
  const records = signal<FeedbackReceiptRecord[]>([...seeded]);
  const log = signal('');
  const unread = () => countUnreadReceipts(records());

  const openDialog = (initialPage: FeedbackPage) => {
    page.set(initialPage);
    dialogOpen.set(true);
  };

  return (
    <ThemeProvider reduceMotion>
      <View style={{ padding: 16, gap: 12, width: 760 }}>
        <OcButton label="Open feedback" onPress={() => openDialog('submit')} />
        <OcButton label="Open history" onPress={() => openDialog('history')} />
        <FeedbackBadge
          unreadCount={unread()}
          onPress={() => log.set('badge')}
        />
        <OcText testID="feedback-log">{log()}</OcText>
        <OcText testID="feedback-record-count">{String(records().length)}</OcText>
        <FeedbackDialog
          open={dialogOpen()}
          configured
          environment={{ appVersion: '0.5.0', locale: 'en-US', platform: 'test' }}
          diagnostics={{
            errorName: 'TypeError',
            errorMessage: 'boom https://user:pass@example.com/x?token=abc',
            logs: ['line one', 'C:\\Users\\me\\secret.txt'],
          }}
          developerMode
          activePage={page()}
          history={{
            records: records(),
            onRefresh: () => log.set('refresh'),
            onDelete: record => {
              records.set(records().filter(item => item.reportId !== record.reportId));
              log.set('deleted:' + record.reportId);
            },
            onMarkRead: record => {
              records.set(records().map(item => item.reportId === record.reportId
                ? {
                    ...item,
                    readResponseUpdatedAt: item.officialResponse?.updatedAt,
                  }
                : item));
              log.set('read:' + record.reportId);
            },
          }}
          onSubmit={async submission => {
            const result = {
              reportId: 'report-1',
              receiptToken: 'tok-1',
              status: 'received' as const,
              submittedAt: '2026-01-04T08:00:00.000Z',
            };
            await testStore.add(submission, result);
            records.set(await testStore.list());
            log.set('submitted:' + submission.kind + ':' + submission.message);
            return { result, receiptSaved: true };
          }}
          onRequestClose={() => dialogOpen.set(false)}
          onPageChange={next => page.set(next)}
        />
      </View>
    </ThemeProvider>
  );
}
mount(FeedbackTestApp);
