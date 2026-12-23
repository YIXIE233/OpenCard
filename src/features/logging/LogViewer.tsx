import { Scroll, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcEmpty } from '../../components/base/OcEmpty';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { APP_OUTPUT_SEVERITIES, appOutputBuffer } from './appOutput';
import type { AppOutputBuffer, AppOutputEntry, AppOutputSeverity } from './appOutput';

export interface LogViewerProps {
  /** Buffer to display; defaults to the shared app output buffer. */
  buffer?: AppOutputBuffer;
  testID?: string;
  /** Fired after the Clear button empties the buffer. */
  onClear?: () => void;
  /** Fired when a row is activated to copy its text (host owns clipboard). */
  onCopyEntry?: (entry: AppOutputEntry, text: string) => void;
}

const SEVERITY_TONES: Record<AppOutputSeverity, 'muted' | 'success' | 'warning' | 'danger'> = {
  info: 'muted',
  success: 'success',
  warning: 'warning',
  error: 'danger',
};

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds());
}

function entryCopyText(entry: AppOutputEntry): string {
  return entry.detail ? entry.message + '\n' + entry.detail : entry.message;
}

/** Output panel: severity filter chips, text search, and copyable rows. */
export function LogViewer(props: LogViewerProps) {
  const theme = useOcTheme();
  const buffer = props.buffer ?? appOutputBuffer;
  // Exclusive severity filter: null shows all, otherwise only that severity.
  const active = signal<AppOutputSeverity | null>(null);
  const query = signal('');

  const toggleSeverity = (severity: AppOutputSeverity) => {
    active.set(active() === severity ? null : severity);
  };
  const visible = () => buffer.filter(
    new Set(active() ? [active() as AppOutputSeverity] : APP_OUTPUT_SEVERITIES),
    query(),
  );
  const counts = () => buffer.counts();
  const clear = () => {
    buffer.clear();
    props.onClear?.();
  };
  const copyEntry = (entry: AppOutputEntry) => props.onCopyEntry?.(entry, entryCopyText(entry));

  const rows = () => visible().map(entry => (
    <View
      role="button"
      focusable
      accessibilityLabel={t('app.problems.copyOutput')}
      onPress={() => copyEntry(entry)}
      style={{
        flexDirection: 'row', gap: theme.number('space-sm'), alignItems: 'flex-start',
        paddingVertical: theme.number('space-2xs'), paddingHorizontal: theme.number('space-xs'),
        borderBottomWidth: hairline(), borderBottomColor: theme.staticColor('border-muted'),
      }}
    >
      <OcText size="xs" tone="subtle" mono style={{ minWidth: 64 }}>{formatTime(entry.timestamp)}</OcText>
      <OcText size="xs" tone={SEVERITY_TONES[entry.severity]} bold style={{ minWidth: 52 }}>
        {t('app.problems.severities.' + entry.severity)}
      </OcText>
      <View style={{ flex: 1, minWidth: 0 }}>
        <OcText size="sm">{entry.message}</OcText>
        {entry.detail ? <OcText size="xs" tone="muted" mono>{entry.detail}</OcText> : null}
        {entry.code ? <OcText size="xs" tone="subtle" mono>{entry.code}</OcText> : null}
      </View>
    </View>
  ));

  return (
    <View testID={props.testID ?? 'log-viewer'} style={{ gap: theme.number('space-sm'), minWidth: 0 }}>
      <View
        style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.number('space-xs') }}
        accessibilityLabel={t('app.problems.severityFilter')}
      >
        {APP_OUTPUT_SEVERITIES.map(severity => (
          <OcButton
            size="sm"
            variant={active() === severity ? 'solid' : 'soft'}
            label={t('app.problems.severities.' + severity) + ' ' + counts()[severity]}
            accessibilityLabel={t('app.problems.severities.' + severity)}
            testID={'log-severity-' + severity}
            onPress={() => toggleSeverity(severity)}
          />
        ))}
        <View style={{ flex: 1, minWidth: 160 }}>
          <OcFieldInput
            testID="log-search"
            value={query()}
            placeholder={t('app.problems.filter')}
            accessibilityLabel={t('app.problems.filter')}
            onChange={value => query.set(value)}
          />
        </View>
        <OcButton
          size="sm"
          variant="ghost"
          icon="mdiTrashCanOutline"
          label={t('app.problems.clearOutput')}
          testID="log-clear"
          onPress={clear}
        />
      </View>
      {buffer.list().length === 0 ? (
        <OcEmpty label={t('app.problems.outputEmpty')} testID="log-empty" />
      ) : visible().length === 0 ? (
        <OcEmpty label={t('app.problems.outputFilterEmpty')} testID="log-filter-empty" />
      ) : (
        <Scroll style={{ maxHeight: 320 }} testID="log-rows">{rows()}</Scroll>
      )}
    </View>
  );
}
