import { Scroll, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { CardProperties } from '../card-properties/CardProperties';
import type { CardPropertiesProps } from '../card-properties/types';
import type { DialogOpener, RevisionPair } from './designerPorts';

export function CdeRightInspectorPanel(props: {
  inspector: CardPropertiesProps;
  comparison?: RevisionPair;
  frozen: boolean;
  open: DialogOpener;
}) {
  const theme = useOcTheme();
  return <View testID="cde-right" style={{ width: 290, gap: 8, padding: 10, backgroundColor: theme.color('bg-surface') }}>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <OcText bold style={{ flex: 1 }}>{t('cardDesigner.panels.properties')}</OcText>
      <OcButton size="sm" label="+" testID="cde-add-field" disabled={props.frozen}
        accessibilityLabel={t('cardDesigner.dataTable.createField')} onPress={() => props.open('additional')} />
    </View>
    <Scroll style={{ flex: 1 }}>
      {props.comparison ? <View testID="cde-field-diff" style={{ gap: 8 }}>
        {(props.comparison.fields ?? []).map(field => <View style={{ gap: 3 }}>
          <OcText bold size="sm">{field.label}</OcText>
          <OcText tone="danger" size="sm">{'− ' + (field.before ?? '∅')}</OcText>
          <OcText tone="success" size="sm">{'+ ' + (field.after ?? '∅')}</OcText>
        </View>)}
      </View> : <CardProperties {...props.inspector} disabled={props.frozen || props.inspector.disabled} />}
    </Scroll>
  </View>;
}
