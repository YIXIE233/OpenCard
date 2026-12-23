import { View } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import type { PdfViewerErrorKind, PdfViewerPorts } from './PdfViewerModel';

export function PdfErrorStrip(props: {
  problem: { kind: PdfViewerErrorKind; message: string };
  source: string;
  ports: PdfViewerPorts;
  onError: (message: string) => void;
}) {
  const theme = useOcTheme();
  return (
    <View
      testID="pdf-error-strip"
      style={{
        position: 'absolute', top: 56, alignSelf: 'center',
        flexDirection: 'row', alignItems: 'center', gap: theme.number('space-sm'),
        paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-xs'),
        borderRadius: theme.number('radius-control'), borderWidth: hairline(),
        borderColor: theme.color('border-default'), backgroundColor: theme.color('bg-raised'),
        boxShadow: theme.token('shadow-md'),
      }}
    >
      <OcText testID="pdf-error" size="sm" tone="danger">
        {t('editorUi.pdf.' + props.problem.kind) + (props.problem.message ? ': ' + props.problem.message : '')}
      </OcText>
      {props.ports.openWithSystem ? (
        <OcButton
          testID="pdf-open-system"
          label={t('unsupportedFile.openWithSystem')}
          variant="soft"
          size="sm"
          onPress={async () => {
            const source = props.source;
            try { await props.ports.openWithSystem?.(source); }
            catch (cause) {
              if (props.source === source) props.onError(String(cause));
            }
          }}
        />
      ) : null}
    </View>
  );
}
