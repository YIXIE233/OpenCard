import { signal, Scroll, View } from 'nsh';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { InstanceSettings } from './CdeLeftLayersPanel';
import type { DesignerProjection, DesignerIntent } from './designerPorts';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { CardProperties } from '../card-properties/CardProperties';
import type { CardPropertiesProps } from '../card-properties/types';
import type { DialogOpener, RevisionPair } from './designerPorts';

export function CdeRightInspectorPanel(props: {
  inspector: CardPropertiesProps;
  state?: DesignerProjection;
  send?: (intent: DesignerIntent) => void;
  comparison?: RevisionPair;
  frozen: boolean;
  open: DialogOpener;
}) {
  const theme = useOcTheme();
  const search = signal(false), query = signal(''), deleting = signal(false);
  const alpha = signal(props.inspector.sortMode === 'alphabetical');
  const count = () => props.state?.selected.length ?? 1;
  const active = () => props.state?.instances.find(i => i.id === props.state?.cardId);
  const matches = (s: string) => s.toLowerCase().includes(query().toLowerCase());
  const properties = () => <CardProperties {...props.inspector} disabled={props.frozen || props.inspector.disabled}
    fields={props.inspector.fields.filter(f => matches(f.definition.title) || matches(f.definition.key))}
    compact showReadAt={false} sortMode={alpha() ? 'alphabetical' : 'category'} deleteMode={deleting()} />;
  return <View testID="cde-right" style={{ flex: 1, minHeight: 0,
    borderRadius: 10, backgroundColor: theme.color('bg-surface'), boxShadow: theme.token('shadow-lg') }}>
    <View style={{ height: 29, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8,
      borderBottomWidth: 1, borderColor: theme.color('border-default') }}>
      <OcText style={{ flex: 1 }}>{t('cardDesigner.panels.properties')}</OcText>
      <OcButton size="sm" iconOnly icon="mdiMagnify" active={search()} accessibilityLabel={t('cardDesigner.panels.properties')}
        onPress={() => { search.set(!search()); query.set(''); }} />
      {count() === 1 && <OcButton size="sm" iconOnly icon="mdiPlus" testID="cde-add-field" disabled={props.frozen}
        accessibilityLabel={t('cardDesigner.dataTable.createField')} onPress={() => props.open('additional')} />}
      <OcButton size="sm" iconOnly icon="mdiTrashCanOutline" active={deleting()} disabled={props.frozen}
        accessibilityLabel={t('propertyEditor.actions.delete')} onPress={() => deleting.set(!deleting())} />
      <OcButton size="sm" iconOnly icon="mdiSortAlphabeticalAscending" active={alpha()}
        accessibilityLabel={t('propertyEditor.actions.' + (alpha() ? 'switchToCategory' : 'switchToAlphabetical'))}
        onPress={() => alpha.set(!alpha())} />
    </View>
    {search() && <OcFieldInput fullWidth size="sm" value={query()} onChange={query.set} />}
    <Scroll style={{ flex: 1, padding: 10 }}>
      {props.comparison ? <View testID="cde-field-diff" style={{ gap: 8 }}>
        {(props.comparison.fields ?? []).map(field => <View style={{ gap: 3 }}>
          <OcText bold size="sm">{field.label}</OcText>
          <OcText tone="danger" size="sm">{'− ' + (field.before ?? '∅')}</OcText>
          <OcText tone="success" size="sm">{'+ ' + (field.after ?? '∅')}</OcText>
        </View>)}
      </View> : count() > 1 ? <View testID="cde-multi">
        <OcText bold>{t('cardDesigner.selectionSummary.multipleBlocks', { count: count() })}</OcText>
        {props.state?.layers.filter(l => props.state?.selected.includes(l.id) && matches(l.label))
          .map(l => <OcText>{l.label}</OcText>)}
      </View> : count() === 1 ? properties() : <View testID="cde-document" style={{ gap: 6 }}>
        {props.inspector.recordType?.startsWith('card-') ? properties() : <>
          <OcText bold>{t('propertyEditor.sources.document')}</OcText>
          <OcText>{props.state?.title}</OcText>
          <OcButton size="sm" label={props.state?.widthMm + ' × ' + props.state?.heightMm + ' mm'}
            disabled={props.frozen} onPress={() => props.open('dimensions')} />
          <OcText>{t('cardDesigner.info.' + props.state?.face)}</OcText>
        </>}
      </View>}
      {!props.frozen && props.send && active() && <InstanceSettings active={active()!} state={props.state!} send={props.send} />}
    </Scroll>
  </View>;
}
