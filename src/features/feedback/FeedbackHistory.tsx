import { computed, effect, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcRow } from '../../components/standard/OcRow';
import { getLocale, t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { FeedbackReceiptRecord } from './feedbackReceipts';
import { isReceiptUnread } from './feedbackReceipts';

export interface FeedbackHistoryProps {
  records: readonly FeedbackReceiptRecord[];
  loading?: boolean;
  errorKey?: string;
  refreshing?: boolean;
  developerMode?: boolean;
  testID?: string;
  onRefresh?: () => void;
  /** Host shows the delete confirmation; this fires only on confirm. */
  onDelete?: (record: FeedbackReceiptRecord) => void;
  /** Fired once when a record with an unread official response is viewed. */
  onMarkRead?: (record: FeedbackReceiptRecord) => void;
}

export function formatFeedbackDate(value: string, locale: string, dateOnly = false): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const options = dateOnly
    ? { year: 'numeric', month: '2-digit', day: '2-digit' } as const
    : { dateStyle: 'medium', timeStyle: 'short' } as const;
  return new Intl.DateTimeFormat(locale, options).format(date);
}

type StatusTone = 'accent' | 'subtle' | 'muted';

function statusTone(status: string): StatusTone {
  if (status === 'answered') return 'accent';
  if (status === 'closed') return 'subtle';
  return 'muted';
}

/**
 * Receipt history: record list plus detail pane. Official responses render
 * as plain text lines (NSH has no markdown/v-html surface here).
 */
export function FeedbackHistory(props: FeedbackHistoryProps) {
  const theme = useOcTheme();
  const locale = getLocale();
  const selectedId = signal<string | null>(null);
  let markedKey = '';

  // Selection is derived: explicit choice wins, otherwise the first record.
  const currentRecord = computed((): FeedbackReceiptRecord | null =>
    props.records.find(record => record.reportId === selectedId())
    ?? props.records[0] ?? null);

  effect(() => {
    const record = currentRecord();
    if (!record?.officialResponse || !isReceiptUnread(record)) return;
    const key = record.reportId + '|' + record.officialResponse.updatedAt;
    if (markedKey === key) return;
    markedKey = key;
    props.onMarkRead?.(record);
  });

  const selectRecord = (reportId: string) => {
    if (selectedId() === reportId) return;
    selectedId.set(reportId);
  };

  const loadingView = (
    <View testID="feedback-history-loading" style={{ padding: theme.number('space-lg') }}>
      <OcText tone="muted">{t('app.feedback.history.loading')}</OcText>
    </View>
  );

  const emptyView = (
    <View
      testID="feedback-history-empty"
      style={{
        gap: theme.number('space-xs'),
        padding: theme.number('space-lg'),
        alignItems: 'center',
      }}
    >
      <OcText bold testID="feedback-history-empty-title">
        {props.errorKey ? t(props.errorKey) : t('app.feedback.history.emptyTitle')}
      </OcText>
      {props.errorKey ? null : (
        <OcText tone="muted" size="sm">{t('app.feedback.history.emptyDescription')}</OcText>
      )}
    </View>
  );

  // NSH runs the component body once; signal-derived content must be
  // produced by functions invoked from JSX so it re-evaluates on change.
  const detailPane = () => {
    const record = currentRecord();
    if (!record) return null;
    return (
      <View style={{ flex: 1, minWidth: 0, gap: theme.number('space-lg') }}>
        <View style={{ gap: theme.number('space-sm') }}>
          <View style={{ flexDirection: 'row', gap: theme.number('space-md') }}>
            <OcText size="xs" tone="muted">{t('app.feedback.kind.' + record.kind)}</OcText>
            <OcText size="xs" tone={statusTone(record.status)}>
              {t('app.feedback.history.status.' + record.status)}
            </OcText>
          </View>
          <OcText size="lg" bold testID="feedback-history-summary">{record.summary}</OcText>
          <OcText size="xs" tone="subtle">
            {t('app.feedback.history.submittedAt') + ' '}
            {formatFeedbackDate(record.submittedAt, locale)}
          </OcText>
        </View>
        {record.officialResponse ? (
          <View
            style={{
              gap: theme.number('space-sm'),
              borderTopWidth: hairline(), borderTopColor: theme.staticColor('border-muted'),
              paddingTop: theme.number('space-lg'),
            }}
          >
            <View style={{ flexDirection: 'row', gap: theme.number('space-sm') }}>
              <OcText bold size="base">{t('app.feedback.history.officialResponse')}</OcText>
              <OcText size="xs" tone="subtle">
                {formatFeedbackDate(record.officialResponse.updatedAt, locale)}
              </OcText>
            </View>
            {record.officialResponse.text.split('\n').map((line, index) => (
              <OcText
                size="sm"
                testID={index === 0 ? 'feedback-response' : undefined}
              >
                {line}
              </OcText>
            ))}
          </View>
        ) : (
          <OcText size="sm" tone="muted">
            {t('app.feedback.history.noResponse.' + record.status)}
          </OcText>
        )}
        {props.errorKey ? (
          <OcText size="sm" tone="danger" testID="feedback-history-error">
            {t(props.errorKey)}
          </OcText>
        ) : null}
        <View style={{ gap: theme.number('space-2xs') }}>
          <OcText size="xs" tone="subtle">{t('app.feedback.history.reportId')}</OcText>
          <OcText size="xs" mono tone="muted">{record.reportId}</OcText>
          {record.lastSyncedAt ? (
            <OcText size="xs" tone="subtle">
              {t('app.feedback.history.lastSyncedAt') + ' '}
              {formatFeedbackDate(record.lastSyncedAt, locale)}
            </OcText>
          ) : null}
        </View>
        <View
          style={{
            flexDirection: 'row', justifyContent: 'space-between', gap: theme.number('space-sm'),
            borderTopWidth: hairline(), borderTopColor: theme.staticColor('border-muted'),
            paddingTop: theme.number('space-sm'),
          }}
        >
          <OcButton
            variant="ghost" size="sm" icon="mdiTrashCanOutline"
            label={t('app.feedback.history.deleteLocal')}
            testID="feedback-history-delete"
            onPress={() => props.onDelete?.(record)}
          />
          {props.developerMode && props.onRefresh ? (
            <OcButton
              size="sm" variant="soft" icon="mdiRefresh"
              label={props.refreshing
                ? t('app.feedback.history.refreshing')
                : t('app.feedback.history.refresh')}
              testID="feedback-history-refresh"
              disabled={props.refreshing}
              onPress={() => props.onRefresh?.()}
            />
          ) : null}
        </View>
      </View>

    );
  };

  const effectiveId = () => selectedId() ?? props.records[0]?.reportId ?? null;

  const listAndDetail = () => (
    <>
      <View
        style={{
          width: 220, gap: theme.number('space-sm'), minWidth: 0,
          paddingRight: theme.number('space-md'),
          borderRightWidth: hairline(), borderRightColor: theme.staticColor('border-muted'),
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <OcText size="xs" tone="muted">{t('app.feedback.history.listLabel')}</OcText>
          <OcText size="xs" tone="subtle">{String(props.records.length)}</OcText>
        </View>
        {props.records.map(item => (
          <OcRow
            as="button"
            testID={'feedback-record-' + item.reportId}
            selected={item.reportId === effectiveId()}
            accessibilityLabel={item.summary}
            onPress={() => selectRecord(item.reportId)}
            title={<OcText truncate bold={item.reportId === effectiveId()}>{item.summary}</OcText>}
            subtitleSlot={(
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <OcText size="xs" tone="subtle">
                  {formatFeedbackDate(item.submittedAt, locale, true)}
                </OcText>
                <OcText size="xs" tone={statusTone(item.status)}>
                  {t('app.feedback.history.status.' + item.status)}
                </OcText>
              </View>
            )}
          />
        ))}
      </View>
      {detailPane()}
    </>
  );

  return (
    <View
      testID={props.testID ?? 'feedback-history'}
      style={{ flexDirection: 'row', gap: theme.number('space-md'), minHeight: 0 }}
    >
      {props.loading ? loadingView
        : props.records.length === 0 ? emptyView
        : listAndDetail()}
    </View>
  );
}
