import { effect, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcCheckbox } from '../../components/base/OcCheckbox';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { OcDialog } from '../../components/standard/OcDialog';
import { OcOptionGroup } from '../../components/standard/OcOptionGroup';
import { OcSelect } from '../../components/standard/OcSelect';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import {
  createFeedbackSubmission,
  FEEDBACK_LIMITS,
  FeedbackServiceError,
} from './feedback';
import type {
  FeedbackDiagnosticInput,
  FeedbackEnvironment,
  FeedbackKind,
  FeedbackPage,
  FeedbackServiceErrorCode,
  FeedbackSubmission,
  FeedbackSubmitResult,
} from './feedback';
import { FeedbackHistory } from './FeedbackHistory';
import type { FeedbackHistoryProps } from './FeedbackHistory';

export interface FeedbackSubmitOutcome {
  result: FeedbackSubmitResult;
  /** False when the receipt could not be saved locally after acceptance. */
  receiptSaved?: boolean;
}

export interface FeedbackDialogProps {
  open: boolean;
  configured: boolean;
  environment: FeedbackEnvironment;
  diagnostics?: FeedbackDiagnosticInput;
  initialKind?: FeedbackKind;
  activePage?: FeedbackPage;
  developerMode?: boolean;
  history?: Omit<FeedbackHistoryProps, 'developerMode'>;
  testID?: string;
  /** Host sends the submission; throws FeedbackServiceError on failure. */
  onSubmit: (submission: FeedbackSubmission) => Promise<FeedbackSubmitOutcome>;
  onRequestClose: () => void;
  onPageChange?: (page: FeedbackPage) => void;
}

type FieldKey = 'message' | 'reproduction' | 'expected' | 'actual' | 'contact';

const SERVICE_ERROR_CODES: readonly string[] = ['unavailable', 'network', 'rejected'];

function errorCodeOf(error: unknown): FeedbackServiceErrorCode {
  if (error instanceof FeedbackServiceError) return error.code;
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && SERVICE_ERROR_CODES.includes(code)) {
      return code as FeedbackServiceErrorCode;
    }
  }
  return 'network';
}

/**
 * Feedback dialog with submit and history pages. Draft state lives here so
 * an unfinished draft survives close/reopen; a completed submission resets
 * the draft on the next open, matching the original dialog behavior.
 */
export function FeedbackDialog(props: FeedbackDialogProps) {
  const theme = useOcTheme();
  const page = signal<FeedbackPage>(props.activePage ?? 'submit');
  const kind = signal<FeedbackKind>(props.initialKind ?? 'suggestion');
  const message = signal('');
  const reproduction = signal('');
  const expected = signal('');
  const actual = signal('');
  const contact = signal('');
  const includeDiagnostics = signal(false);
  const showPreview = signal(false);
  const status = signal<'idle' | 'submitting' | 'success'>('idle');
  const errorKey = signal('');
  const reportId = signal('');
  const receiptSaveFailed = signal(false);

  const submitting = () => status() === 'submitting';
  const canSubmit = () =>
    props.configured && message().trim().length > 0 && status() === 'idle';
  const hasDiagnostics = () =>
    Object.values(props.diagnostics ?? {}).some(value =>
      Array.isArray(value) ? value.length > 0 : Boolean(value));

  let wasOpen = false;
  effect(() => {
    const isOpen = props.open;
    if (isOpen && !wasOpen) {
      page.set(props.activePage ?? 'submit');
      if (status() === 'success') {
        message.set('');
        reproduction.set('');
        expected.set('');
        actual.set('');
        contact.set('');
        status.set('idle');
        reportId.set('');
        receiptSaveFailed.set(false);
      }
      if (!message().trim()) kind.set(props.initialKind ?? 'suggestion');
      includeDiagnostics.set(false);
      showPreview.set(false);
      errorKey.set('');
    }
    wasOpen = isOpen;
  });

  const values: Record<FieldKey, () => string> = {
    message: () => message(),
    reproduction: () => reproduction(),
    expected: () => expected(),
    actual: () => actual(),
    contact: () => contact(),
  };
  const setters: Record<FieldKey, (value: string) => void> = {
    message: value => message.set(value),
    reproduction: value => reproduction.set(value),
    expected: value => expected.set(value),
    actual: value => actual.set(value),
    contact: value => contact.set(value),
  };

  interface FeedbackFieldDef {
    key: FieldKey;
    title: string;
    rows?: number;
    maxLength: number;
    placeholder?: string;
  }

  const fields = (): FeedbackFieldDef[] => [
    {
      key: 'message',
      title: t('app.feedback.fields.' + kind() + '.message'),
      rows: 5,
      maxLength: FEEDBACK_LIMITS.message,
    },
    ...(kind() === 'bug'
      ? (['reproduction', 'expected', 'actual'] as const).map(key => ({
          key,
          title: t('app.feedback.fields.bug.' + key),
          rows: key === 'reproduction' ? 3 : 2,
          maxLength: FEEDBACK_LIMITS.detail,
        }))
      : []),
    {
      key: 'contact',
      title: t('app.feedback.fields.contact'),
      maxLength: FEEDBACK_LIMITS.contact,
      placeholder: t('app.feedback.fields.contactPlaceholder'),
    },
  ];

  const diagnosticsPreview = (): string => {
    try {
      const preview = createFeedbackSubmission(
        {
          kind: 'bug',
          message: message() || 'preview',
          includeDiagnostics: true,
        },
        props.environment,
        props.diagnostics ?? {},
        { reportId: 'preview', submittedAt: 'preview' },
      ).diagnostics;
      return preview ? JSON.stringify(preview, null, 2) : '';
    } catch {
      return '';
    }
  };

  const changePage = (value: string): void => {
    if (submitting()) return;
    if (value !== 'submit' && value !== 'history') return;
    page.set(value);
    props.onPageChange?.(value);
  };

  const changeKind = (value: string): void => {
    if (submitting()) return;
    if (value !== 'bug' && value !== 'suggestion') return;
    kind.set(value);
  };

  const close = (): void => {
    if (!submitting()) props.onRequestClose();
  };

  const submit = async (): Promise<void> => {
    if (page() !== 'submit' || !canSubmit()) return;
    status.set('submitting');
    errorKey.set('');
    try {
      const submission = createFeedbackSubmission(
        {
          kind: kind(),
          message: message(),
          reproduction: kind() === 'bug' ? reproduction() : undefined,
          expected: kind() === 'bug' ? expected() : undefined,
          actual: kind() === 'bug' ? actual() : undefined,
          contact: contact(),
          includeDiagnostics: kind() === 'bug' && includeDiagnostics(),
        },
        props.environment,
        props.diagnostics ?? {},
      );
      const outcome = await props.onSubmit(submission);
      receiptSaveFailed.set(outcome.receiptSaved === false);
      reportId.set(outcome.result.reportId);
      status.set('success');
    } catch (error) {
      status.set('idle');
      errorKey.set('app.feedback.errors.' + errorCodeOf(error));
    }
  };

  const footer = (
    <View style={{ flexDirection: 'row', gap: theme.number('space-sm') }}>
      <OcButton
        variant="ghost"
        testID="feedback-cancel"
        disabled={submitting()}
        label={page() === 'history' || status() === 'success'
          ? t('app.feedback.actions.done')
          : t('app.feedback.actions.cancel')}
        onPress={close}
      />
      {page() === 'submit' && status() !== 'success' ? (
        <OcButton
          variant="solid"
          testID="feedback-submit"
          disabled={!canSubmit()}
          label={submitting()
            ? t('app.feedback.actions.submitting')
            : t('app.feedback.actions.submit')}
          onPress={() => void submit()}
        />
      ) : null}
    </View>
  );

  const submitForm = (
    <View style={{ gap: theme.number('space-lg'), minWidth: 0 }}>
      <View
        style={{
          flexDirection: 'row', alignItems: 'center', gap: theme.number('space-md'),
        }}
      >
        <OcText size="sm" tone="muted">{t('app.feedback.kind.label')}</OcText>
        <OcSelect
          testID="feedback-kind"
          modelValue={kind()}
          disabled={submitting()}
          accessibilityLabel={t('app.feedback.kind.label')}
          options={[
            { value: 'bug', label: t('app.feedback.kind.bug') },
            { value: 'suggestion', label: t('app.feedback.kind.suggestion') },
          ]}
          onChange={changeKind}
        />
      </View>
      <View style={{ gap: theme.number('space-md') }}>
        {fields().map(field => (
          <View style={{ gap: theme.number('space-xs') }}>
            <OcText size="sm" tone="muted">{field.title}</OcText>
            <OcFieldInput
              as={field.rows ? 'textarea' : 'input'}
              style={field.rows ? { minHeight: field.rows * 22 } : undefined}
              testID={'feedback-' + field.key}
              accessibilityLabel={field.title}
              fullWidth
              value={values[field.key]()}
              maxLength={field.maxLength}
              placeholder={field.placeholder}
              disabled={submitting()}
              onChange={setters[field.key]}
            />
          </View>
        ))}
      </View>
      {kind() === 'bug' && hasDiagnostics() ? (
        <OcCheckbox
          checked={includeDiagnostics()}
          disabled={submitting()}
          label={t('app.feedback.diagnostics.include')}
          testID="feedback-include-diagnostics"
          onChange={value => includeDiagnostics.set(value)}
        />
      ) : null}
      {kind() === 'bug' && hasDiagnostics() && includeDiagnostics() ? (
        <View style={{ gap: theme.number('space-xs') }}>
          <OcButton
            variant="ghost" size="sm"
            testID="feedback-diagnostics-toggle"
            label={t('app.feedback.diagnostics.preview')}
            onPress={() => showPreview.set(!showPreview())}
          />
          {showPreview() ? (
            <OcText size="xs" mono tone="muted" testID="feedback-diagnostics-preview">
              {diagnosticsPreview()}
            </OcText>
          ) : null}
        </View>
      ) : null}
      {!props.configured ? (
        <OcText size="sm" tone="muted" testID="feedback-unavailable">
          {t('app.feedback.unavailable')}
        </OcText>
      ) : status() === 'success' ? (
        <OcText size="sm" testID="feedback-success">
          {t('app.feedback.success', { reportId: reportId() })}
        </OcText>
      ) : null}
      {receiptSaveFailed() ? (
        <OcText size="sm" tone="warning" testID="feedback-receipt-save-failed">
          {t('app.feedback.receiptSaveFailed')}
        </OcText>
      ) : errorKey() ? (
        <OcText size="sm" tone="danger" testID="feedback-error">
          {t(errorKey())}
        </OcText>
      ) : null}
    </View>
  );

  return (
    <OcDialog
      open={props.open}
      testID={props.testID ?? 'feedback-dialog'}
      title={t('app.feedback.title')}
      description={t(page() === 'submit'
        ? 'app.feedback.description'
        : 'app.feedback.history.description')}
      as="form"
      size="xl"
      dismissible={!submitting()}
      footer={footer}
      onRequestClose={close}
      onSubmit={() => void submit()}
    >
      <View style={{ gap: theme.number('space-lg'), minWidth: 0 }}>
        <OcOptionGroup
          semantics="tabs"
          testID="feedback-pages"
          value={page()}
          disabled={submitting()}
          accessibilityLabel={t('app.feedback.pages.label')}
          options={[
            { value: 'submit', label: t('app.feedback.pages.submit') },
            { value: 'history', label: t('app.feedback.pages.history') },
          ]}
          onChange={changePage}
        />
        {page() === 'submit' ? submitForm : (
          <FeedbackHistory
            records={props.history?.records ?? []}
            loading={props.history?.loading}
            errorKey={props.history?.errorKey}
            refreshing={props.history?.refreshing}
            developerMode={props.developerMode}
            onRefresh={props.history?.onRefresh}
            onDelete={props.history?.onDelete}
            onMarkRead={props.history?.onMarkRead}
          />
        )}
      </View>
    </OcDialog>
  );
}
