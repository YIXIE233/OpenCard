import { View } from 'nsh';
import { OcButton } from '../base/OcButton';
import { OcIcon } from '../base/OcIcon';
import type { IconToken } from '../base/OcIcon';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import { formatPdfZoom } from './PdfViewerModel';

export type PdfPreviewToolbarAction =
  | 'drawer' | 'zoom-out' | 'zoom-toggle' | 'zoom-in' | 'fit-width' | 'fit-page'
  | 'previous' | 'next' | 'rotate' | 'find' | 'print' | 'save-as';

export interface PdfPreviewToolbarProps {
  page: number;
  total: number;
  zoom: number;
  draft: string;
  canPrint: boolean;
  canSaveAs: boolean;
  onAction: (action: PdfPreviewToolbarAction) => void;
  onDraft: (value: string) => void;
  onSubmitPage: (text: string) => void;
}

export function PdfPreviewToolbar(props: PdfPreviewToolbarProps) {
  const theme = useOcTheme();
  const action = (id: string, icon: IconToken, label: string, key: PdfPreviewToolbarAction, disabled = false) => (
    <OcButton testID={'pdf-' + id} accessibilityLabel={label} variant="ghost" size="sm"
      disabled={disabled} style={{ width: 30, height: 30, paddingHorizontal: 0 }} onPress={() => props.onAction(key)}>
      <OcIcon name={icon} color="#f4f4f5" size={18} />
    </OcButton>
  );
  const divider = () => <View style={{ width: hairline(), height: 20, backgroundColor: theme.color('border-default') }} />;
  return <View testID="pdf-toolbar" style={{
    position: 'absolute', top: 0, left: 0, right: 0, height: 40,
    flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
    paddingHorizontal: theme.number('space-xs'), paddingVertical: theme.number('space-2xs'),
    backgroundColor: '#3b3b3b', boxShadow: theme.token('shadow-lg'),
  }}>
    {action('drawer', 'mdiFormatListBulleted', t('editorUi.pdf.thumbnails'), 'drawer')}
    <View style={{ flex: 1 }} />
    {action('zoom-out', 'mdiMinus', t('editorUi.pdf.zoomOut'), 'zoom-out')}
    <OcButton testID="pdf-zoom-200" variant="ghost" size="sm" onPress={() => props.onAction('zoom-toggle')}>
      <OcText testID="pdf-zoom-label" size="sm" numeric color="#f4f4f5">{formatPdfZoom(props.zoom)}</OcText>
    </OcButton>
    {action('zoom-in', 'mdiPlus', t('editorUi.pdf.zoomIn'), 'zoom-in')}
    {divider()}
    {action('fit-width', 'mdiArrowExpandHorizontal', t('editorUi.pdf.width'), 'fit-width')}
    {action('fit-page', 'mdiFitToPageOutline', t('editorUi.pdf.fit'), 'fit-page')}
    {divider()}
    {action('prev', 'mdiChevronUp', t('editorUi.pdf.previous'), 'previous', props.page <= 1)}
    <OcFieldInput testID="pdf-page-input" accessibilityLabel={t('editorUi.pdf.page')} placeholder={String(props.page)}
      value={props.draft} size="sm" onChange={props.onDraft} onSubmit={e => props.onSubmitPage(e.text)}
      style={{ width: 42, textAlign: 'center', backgroundColor: '#292929', color: '#ffffff' }} />
    <OcText testID="pdf-page-label" size="sm" numeric color="#f4f4f5">
      {String(props.page) + ' / ' + String(props.total)}
    </OcText>
    {action('next', 'mdiChevronDown', t('editorUi.pdf.next'), 'next', props.page >= props.total)}
    {divider()}
    {action('rotate', 'mdiRedoVariant', t('editorUi.pdf.rotate'), 'rotate')}
    <View style={{ flex: 1 }} />
    {action('find', 'mdiMagnify', t('editorUi.pdf.search'), 'find')}
    {action('print', 'mdiPrinter', t('editorUi.pdf.print'), 'print', !props.canPrint)}
    {action('save-as', 'mdiContentSaveOutline', t('editorUi.pdf.saveAs'), 'save-as', !props.canSaveAs)}
  </View>;
}
