import { signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcOptionGroup } from '../../components/standard/OcOptionGroup';
import { useOcTheme } from '../../theme/ThemeProvider';
import { ExportCell, ExportNumberField, ExportRow, ExportSectionTitle,
  ExportSelectField, ExportSwitchField, ExportTextField } from './ExportFields';
import { ExportPaperFields } from './ExportPaperFields';
import { allowedVariablesFor, applyRuleKind, dpiPresetValue, matchDpiPreset,
  matchExportDocuments } from './exportModel';
import type { ExportFaces, ExportImagesRule, ExportObjectsRule, ExportProfile,
  ExportRule, ExportRuleKind } from './exportTypes';
import { t } from '../../foundation/i18n';
import { msg, exportLabel } from './exportMessages';

export interface ExportProfileEditorProps {
  profile: ExportProfile;
  documents: readonly string[];
  disabled?: boolean;
  onChange: (profile: ExportProfile) => void;
}

const KIND_OPTIONS = () => [
  { value: 'images', label: msg('ruleImages') }, { value: 'pdf', label: msg('rulePdf') },
  { value: 'objects', label: msg('ruleObjects') },
];
const SCOPE_OPTIONS = () => [
  { value: 'instances', label: msg('selectionInstances') }, { value: 'blueprint', label: msg('selectionBlueprint') },
  { value: 'blueprint-and-instances', label: msg('selectionAll') },
];
const FORMAT_OPTIONS = () => [{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPEG' }];
const FACES_OPTIONS = () => [
  { value: 'front', label: msg('facesFront') }, { value: 'back', label: msg('facesBack') },
  { value: 'both', label: msg('facesBoth') },
];
const DPI_OPTIONS = () => [
  { value: 'draft', label: msg('dpiPresets.draft') }, { value: 'standard', label: msg('dpiPresets.standard') },
  { value: 'print', label: msg('dpiPresets.print') }, { value: 'custom', label: msg('dpiPresets.custom') },
];
const CONFLICT_OPTIONS = () => [
  { value: 'replace', label: msg('conflictReplace') }, { value: 'skip', label: msg('conflictSkip') },
];
const ERROR_POLICY_OPTIONS = () => [
  { value: 'continue', label: msg('errorContinue') }, { value: 'stop', label: msg('errorStop') },
];
const DENSITY_OPTIONS = () => [
  { value: 'sparse', label: msg('watermark.densitySparse') }, { value: 'normal', label: msg('watermark.densityNormal') },
  { value: 'dense', label: msg('watermark.densityDense') },
];

type FormatRule = ExportImagesRule | ExportObjectsRule;

function FileNameField(props: {
  value: string;
  kind: ExportRuleKind;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const theme = useOcTheme();
  return (
    <View style={{ gap: theme.number('space-2xs'), minWidth: 0 }}>
      <ExportTextField
        label={msg(props.kind === 'objects' ? 'objectName' : 'fileName')}
        value={props.value}
        placeholder={exportLabel('template')}
        disabled={props.disabled}
        onChange={value => props.onChange(value)}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.number('space-2xs') }}>
        <Each of={allowedVariablesFor(props.kind)} key={key => key}>
          {key => (
            <OcButton
              size="sm"
              variant="ghost"
              disabled={props.disabled}
              label={'{{' + key() + '}}'}
              onPress={() => props.onChange(props.value + '{{' + key() + '}}')}
            />
          )}
        </Each>
      </View>
      <OcText size="xs" tone="subtle">
        {exportLabel('variables') + ': ' + allowedVariablesFor(props.kind)
          .map(key => msg('variables.' + key.replace(':', '_'))).join(', ')}
      </OcText>
    </View>
  );
}

function FormatDpiFields(props: {
  rule: FormatRule;
  disabled?: boolean;
  onChange: (rule: FormatRule) => void;
}) {
  const rule = () => props.rule;
  const set = (patch: Partial<Pick<FormatRule, 'dpi' | 'format' | 'quality'>>) => props.onChange({ ...rule(), ...patch });
  const custom = signal(false);
  const preset = () => custom() ? 'custom' : matchDpiPreset(rule().dpi);
  return (
    <View style={{ gap: 0, minWidth: 0 }}>
      <ExportRow>
        <ExportCell>
          <ExportSelectField
            label={msg('format')}
            value={rule().format}
            options={FORMAT_OPTIONS()}
            disabled={props.disabled}
            onChange={value => set({ format: value as FormatRule['format'] })}
          />
        </ExportCell>
        <ExportCell>
          <ExportSelectField
            label={msg('dpiPreset')}
            value={preset()}
            options={DPI_OPTIONS()}
            disabled={props.disabled}
            onChange={value => {
              const dpi = dpiPresetValue(value);
              custom.set(value === 'custom');
              if (dpi != null) set({ dpi });
            }}
          />
        </ExportCell>
        {preset() === 'custom' ? (
          <ExportCell>
            <ExportNumberField label="DPI" min={72} value={rule().dpi}
              disabled={props.disabled} onChange={dpi => set({ dpi })} />
          </ExportCell>
        ) : null}
      </ExportRow>
      {rule().format === 'jpeg' ? (
        <ExportNumberField label={exportLabel('quality')} suffix="%" min={1}
          value={Math.round(rule().quality * 100)} hint={exportLabel('qualityHint')}
          disabled={props.disabled}
          onChange={percent => set({ quality: Math.min(100, Math.max(1, percent)) / 100 })} />
      ) : null}
    </View>
  );
}

export function ExportProfileEditor(props: ExportProfileEditorProps) {
  const theme = useOcTheme();
  const profile = () => props.profile;
  const rule = () => profile().rule;
  const disabled = () => props.disabled;
  const update = (patch: Partial<ExportProfile>) =>
    props.onChange({ ...profile(), ...patch });
  const updateRule = (next: ExportRule) => update({ rule: next });
  const matched = () =>
    matchExportDocuments(profile().documents, props.documents).length;
  const watermark = () => profile().watermark;
  const setWatermark = (patch: Partial<ExportProfile['watermark']>) =>
    update({ watermark: { ...watermark(), ...patch } });

  const imagesRule = () => { const r = rule(); return r.kind === 'images' ? r : null; };
  const objectsRule = () => { const r = rule(); return r.kind === 'objects' ? r : null; };
  const pdfRule = () => { const r = rule(); return r.kind === 'pdf' ? r : null; };

  return (
    <View style={{ gap: theme.number('space-md'), minWidth: 0 }}>
      <ExportSectionTitle title={msg('sections.content')} />
      <ExportTextField label={msg('name')} value={profile().name}
        placeholder={msg('name')} disabled={disabled()}
        onChange={name => update({ name })} />
      <ExportTextField
        label={msg('documents')}
        value={profile().documents.join('\n')}
        placeholder={msg('searchDocuments')}
        hint={t('projectExport.matchedDocuments', { count: matched() })}
        disabled={disabled()}
        multiline
        onChange={raw => update({
          documents: raw.split('\n').map(line => line.trim()).filter(line => line !== ''),
        })}
      />
      {rule().kind !== 'objects' ? (
        <ExportSelectField
          label={msg('selection')}
          value={profile().selection}
          options={SCOPE_OPTIONS()}
          disabled={disabled()}
          onChange={value => update({ selection: value as ExportProfile['selection'] })}
        />
      ) : null}

      <ExportSectionTitle title={msg('sections.rule')} />
      <OcOptionGroup
        accessibilityLabel={msg('rule')}
        options={KIND_OPTIONS()}
        value={rule().kind}
        disabled={disabled()}
        onChange={value => props.onChange(
          applyRuleKind(profile(), value as ExportRuleKind),
        )}
      />

      {imagesRule() ? (
        <View style={{ gap: theme.number('space-md'), minWidth: 0 }}>
          <FormatDpiFields
            rule={imagesRule()!}
            disabled={disabled()}
            onChange={next => updateRule(next as ExportImagesRule)}
          />
          <ExportRow>
            <ExportCell>
              <ExportSelectField label={msg('faces')} value={imagesRule()!.faces}
                options={FACES_OPTIONS()} disabled={disabled()}
                onChange={value => updateRule({ ...imagesRule()!, faces: value as ExportFaces })} />
            </ExportCell>
            <ExportCell>
              <ExportNumberField
                label={exportLabel('bleed')}
                suffix="mm"
                min={0}
                value={imagesRule()!.bleedMm ?? 0}
                placeholder={exportLabel('documentDefault')}
                hint={exportLabel('bleedDefault')}
                allowEmpty
                disabled={disabled()}
                onClear={() => updateRule({ ...imagesRule()!, bleedMm: null })}
                onChange={bleedMm => updateRule({ ...imagesRule()!, bleedMm })}
              />
            </ExportCell>
          </ExportRow>
          <FileNameField
            value={imagesRule()!.fileName}
            kind="images"
            disabled={disabled()}
            onChange={fileName => updateRule({ ...imagesRule()!, fileName })}
          />
        </View>
      ) : null}

      {objectsRule() ? (
        <View style={{ gap: theme.number('space-md'), minWidth: 0 }}>
          <FormatDpiFields
            rule={objectsRule()!}
            disabled={disabled()}
            onChange={next => updateRule(next as ExportObjectsRule)}
          />
          <OcText size="sm">{exportLabel('facesBoth')}</OcText>
          <OcText size="sm" tone="muted">
            {exportLabel('noBleed')}
          </OcText>
          <FileNameField
            value={objectsRule()!.fileName}
            kind="objects"
            disabled={disabled()}
            onChange={fileName => updateRule({ ...objectsRule()!, fileName })}
          />
        </View>
      ) : null}

      {pdfRule() ? (
        <View style={{ gap: theme.number('space-md'), minWidth: 0 }}>
          <OcText size="sm" tone="muted">{exportLabel('imposed')}</OcText>
          <ExportRow>
            <ExportCell>
              <ExportSelectField label={msg('faces')} value={pdfRule()!.faces}
                options={FACES_OPTIONS()} disabled={disabled()}
                onChange={value => updateRule({ ...pdfRule()!, faces: value as ExportFaces })} />
            </ExportCell>
            <ExportCell>
              <ExportSwitchField
                label={msg('useAmount')}
                checked={pdfRule()!.useAmount}
                disabled={disabled()}
                onChange={useAmount => updateRule({ ...pdfRule()!, useAmount })}
              />
            </ExportCell>
          </ExportRow>
          <FileNameField
            value={pdfRule()!.fileName}
            kind="pdf"
            disabled={disabled()}
            onChange={fileName => updateRule({ ...pdfRule()!, fileName })}
          />
          <ExportPaperFields
            paper={pdfRule()!.paper}
            faces={pdfRule()!.faces}
            disabled={disabled()}
            onChange={paper => updateRule({ ...pdfRule()!, paper })}
          />
        </View>
      ) : null}

      <ExportSectionTitle title={msg('sections.watermark')} />
      <ExportSwitchField label={msg('watermark.enabled')} checked={watermark().enabled}
        disabled={disabled()} onChange={enabled => setWatermark({ enabled })} />
      {watermark().enabled ? (
        <View style={{ gap: theme.number('space-md'), minWidth: 0 }}>
          <ExportTextField label={msg('watermark.text')} value={watermark().text}
            placeholder={msg('watermark.text')} disabled={disabled()} multiline
            onChange={text => setWatermark({ text })} />
          <ExportRow>
            <ExportCell>
              <ExportNumberField label={msg('watermark.angle')} suffix="°" value={watermark().angle}
                disabled={disabled()} onChange={angle => setWatermark({ angle })} />
            </ExportCell>
            <ExportCell>
              <ExportSelectField label={msg('watermark.density')} value={watermark().density}
                options={DENSITY_OPTIONS()} disabled={disabled()}
                onChange={value => setWatermark({
                  density: value as ExportProfile['watermark']['density'] })} />
            </ExportCell>
            <ExportCell>
              <ExportNumberField label={msg('watermark.opacity')} suffix="%" min={0}
                value={Math.round(watermark().opacity * 100)} disabled={disabled()}
                onChange={percent => setWatermark({
                  opacity: Math.min(100, Math.max(0, percent)) / 100 })} />
            </ExportCell>
          </ExportRow>
          <ExportRow>
            <ExportCell>
              <ExportNumberField label={msg('watermark.size')} suffix="mm" min={1} value={watermark().size}
                disabled={disabled()} onChange={size => setWatermark({ size })} />
            </ExportCell>
            <ExportCell>
              <ExportTextField label={msg('watermark.color')} value={watermark().color}
                placeholder="#808080" disabled={disabled()}
                onChange={color => setWatermark({ color })} />
            </ExportCell>
          </ExportRow>
        </View>
      ) : null}

      <ExportSectionTitle title={msg('sections.output')} />
      <ExportTextField label={msg('outputDirectory')} value={profile().output.directory}
        placeholder={msg('outputDirectoryHint')} disabled={disabled()}
        onChange={directory => update({ output: { ...profile().output, directory } })} />
      <ExportRow>
        <ExportCell>
          <ExportSelectField label={msg('conflict')} value={profile().output.conflict}
            options={CONFLICT_OPTIONS()} disabled={disabled()}
            onChange={value => update({ output: { ...profile().output,
              conflict: value as ExportProfile['output']['conflict'] } })} />
        </ExportCell>
        <ExportCell>
          <ExportSelectField label={msg('errorPolicy')} value={profile().errorPolicy}
            options={ERROR_POLICY_OPTIONS()} disabled={disabled()}
            onChange={value => update({
              errorPolicy: value as ExportProfile['errorPolicy'] })} />
        </ExportCell>
        <ExportCell>
          <ExportSwitchField label={msg('openFolder')} checked={profile().output.openFolder}
            disabled={disabled()}
            onChange={openFolder => update({ output: { ...profile().output, openFolder } })} />
        </ExportCell>
      </ExportRow>
    </View>
  );
}
