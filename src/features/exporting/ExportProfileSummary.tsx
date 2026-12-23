import { View } from 'nsh';
import { OcIcon } from '../../components/base/OcIcon';
import { OcText } from '../../components/base/OcText';
import { OcSwitch } from '../../components/base/OcSwitch';
import { t } from '../../foundation/i18n';
import { matchDpiPreset, matchExportDocuments } from './exportModel';
import type { ExportProfile } from './exportTypes';

const msg = (key: string) => t('projectExport.' + key);
const selection = { instances: 'selectionInstances', blueprint: 'selectionBlueprint', 'blueprint-and-instances': 'selectionAll' };
const rules = { images: 'ruleImages', pdf: 'rulePdf', objects: 'ruleObjects' };
const faces = { front: 'facesFront', back: 'facesBack', both: 'facesBoth' };

export function ExportProfileSummary(props: { profile: ExportProfile; documents: readonly string[] }) {
  const rule = () => props.profile.rule;
  const section = (id: string, icon: string) => <View style={{ paddingLeft: 16, height: 32, flexDirection: 'row',
    gap: 7, alignItems: 'center' }}>
    <OcIcon name={icon} size={15} tone="muted" />
    <OcText>{msg('sections.' + id)}</OcText>
  </View>;
  const field = (id: string, value: string | boolean) =>
    <View style={{ minHeight: 32, paddingLeft: 28, paddingVertical: 5, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <OcIcon name={typeof value === 'boolean' ? 'mdiToggleSwitchOutline' : 'mdiFormatText'} size={14} tone="muted" />
      <OcText style={{ width: 70 }}>{msg(id)}</OcText>
      {typeof value === 'boolean' ? <View style={{ pointerEvents: 'none' }}>
        <OcSwitch checked={value} accessibilityLabel={msg(id)} /></View> : <OcText style={{ flex: 1 }}>{value}</OcText>}
    </View>;
  const dpi = () => matchDpiPreset(rule().dpi) === 'custom' ? rule().dpi + ' DPI' : msg('dpiPresets.' + matchDpiPreset(rule().dpi));
  const kind = () => {
    const r = rule();
    return <>
      {field('rule', msg(rules[r.kind]))}
      {r.kind !== 'objects' && field('faces', msg(faces[r.faces]))}
      {r.kind === 'pdf' ? field('useAmount', r.useAmount) : field('dpiPreset', dpi())}
      {field(r.kind === 'objects' ? 'objectName' : 'fileName', r.fileName)}
      {r.kind === 'pdf' ? field('paper.size', r.paper.size.toUpperCase()) : field('format', r.format.toUpperCase())}
    </>;
  };
  return <View testID="export-summary" style={{ minWidth: 0 }}>
    {section('content', 'mdiCardsOutline')}
    {field('name', props.profile.name)}
    {field('documents', '')}
    <OcText style={{ marginLeft: 28, paddingVertical: 5 }}>{props.profile.documents.join('\n')}</OcText>
    <OcText size="xs" tone="muted" style={{ alignSelf: 'flex-end' }}>{t('projectExport.matchedDocuments',
      { count: matchExportDocuments(props.profile.documents, props.documents).length })}</OcText>
    {rule().kind !== 'objects' && field('selection', msg(selection[props.profile.selection]))}
    {section('rule', 'mdiCogOutline')}{kind()}
    {section('watermark', 'mdiFormatColorText')}{field('watermark.enabled', props.profile.watermark.enabled)}
    {props.profile.watermark.enabled && field('watermark.text', props.profile.watermark.text)}
    {section('output', 'mdiFolder')}{field('outputDirectory', props.profile.output.directory)}
    {field('openFolder', props.profile.output.openFolder)}
  </View>;
}
