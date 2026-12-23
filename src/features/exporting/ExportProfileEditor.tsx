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
import { EXPORT_VARIABLE_LABELS } from './exportTypes';

export interface ExportProfileEditorProps {
  profile: ExportProfile;
  documents: readonly string[];
  disabled?: boolean;
  onChange: (profile: ExportProfile) => void;
}

const KIND_OPTIONS = [
  { value: 'images', label: 'Images' }, { value: 'pdf', label: 'PDF' },
  { value: 'objects', label: 'Objects' },
];
const SCOPE_OPTIONS = [
  { value: 'instances', label: 'Instances' }, { value: 'blueprint', label: 'Blueprint' },
  { value: 'blueprint-and-instances', label: 'Blueprint and instances' },
];
const FORMAT_OPTIONS = [{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPEG' }];
const FACES_OPTIONS = [
  { value: 'front', label: 'Front' }, { value: 'back', label: 'Back' },
  { value: 'both', label: 'Both faces' },
];
const DPI_OPTIONS = [
  { value: 'draft', label: 'Draft (150)' }, { value: 'standard', label: 'Standard (300)' },
  { value: 'print', label: 'Print (600)' }, { value: 'custom', label: 'Custom' },
];
const CONFLICT_OPTIONS = [
  { value: 'replace', label: 'Replace existing' }, { value: 'skip', label: 'Skip existing' },
];
const ERROR_POLICY_OPTIONS = [
  { value: 'continue', label: 'Continue on error' }, { value: 'stop', label: 'Stop on error' },
];
const DENSITY_OPTIONS = [
  { value: 'sparse', label: 'Sparse' }, { value: 'normal', label: 'Normal' },
  { value: 'dense', label: 'Dense' },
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
        label="File name"
        value={props.value}
        placeholder="File name template"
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
        {'Variables: ' + allowedVariablesFor(props.kind)
          .map(key => EXPORT_VARIABLE_LABELS[key] ?? key).join(', ')}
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
            label="Format"
            value={rule().format}
            options={FORMAT_OPTIONS}
            disabled={props.disabled}
            onChange={value => set({ format: value as FormatRule['format'] })}
          />
        </ExportCell>
        <ExportCell>
          <ExportSelectField
            label="Resolution"
            value={preset()}
            options={DPI_OPTIONS}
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
        <ExportNumberField label="Quality" suffix="%" min={1}
          value={Math.round(rule().quality * 100)} hint="JPEG quality (1-100)"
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
      <ExportSectionTitle title="Content" />
      <ExportTextField label="Profile name" value={profile().name}
        placeholder="Profile name" disabled={disabled()}
        onChange={name => update({ name })} />
      <ExportTextField
        label="Documents"
        value={profile().documents.join('\n')}
        placeholder="One document pattern per line"
        hint={matched() + ' documents matched'}
        disabled={disabled()}
        multiline
        onChange={raw => update({
          documents: raw.split('\n').map(line => line.trim()).filter(line => line !== ''),
        })}
      />
      {rule().kind !== 'objects' ? (
        <ExportSelectField
          label="Scope"
          value={profile().selection}
          options={SCOPE_OPTIONS}
          disabled={disabled()}
          onChange={value => update({ selection: value as ExportProfile['selection'] })}
        />
      ) : null}

      <ExportSectionTitle title="Export type" />
      <OcOptionGroup
        accessibilityLabel="Export type"
        options={KIND_OPTIONS}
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
              <ExportSelectField label="Faces" value={imagesRule()!.faces}
                options={FACES_OPTIONS} disabled={disabled()}
                onChange={value => updateRule({ ...imagesRule()!, faces: value as ExportFaces })} />
            </ExportCell>
            <ExportCell>
              <ExportNumberField
                label="Bleed"
                suffix="mm"
                min={0}
                value={imagesRule()!.bleedMm ?? 0}
                placeholder="Document default"
                hint="Empty uses each document bleed"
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
          <OcText size="sm">Both faces (front + back)</OcText>
          <OcText size="sm" tone="muted">
            Bleed is forced to 0 mm for objects.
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
          <OcText size="sm" tone="muted">300 DPI (imposed PDF)</OcText>
          <ExportRow>
            <ExportCell>
              <ExportSelectField label="Faces" value={pdfRule()!.faces}
                options={FACES_OPTIONS} disabled={disabled()}
                onChange={value => updateRule({ ...pdfRule()!, faces: value as ExportFaces })} />
            </ExportCell>
            <ExportCell>
              <ExportSwitchField
                label="Use amount"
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

      <ExportSectionTitle title="Watermark" />
      <ExportSwitchField label="Watermark" checked={watermark().enabled}
        disabled={disabled()} onChange={enabled => setWatermark({ enabled })} />
      {watermark().enabled ? (
        <View style={{ gap: theme.number('space-md'), minWidth: 0 }}>
          <ExportTextField label="Watermark text" value={watermark().text}
            placeholder="Watermark text" disabled={disabled()} multiline
            onChange={text => setWatermark({ text })} />
          <ExportRow>
            <ExportCell>
              <ExportNumberField label="Angle" suffix="deg" value={watermark().angle}
                disabled={disabled()} onChange={angle => setWatermark({ angle })} />
            </ExportCell>
            <ExportCell>
              <ExportSelectField label="Density" value={watermark().density}
                options={DENSITY_OPTIONS} disabled={disabled()}
                onChange={value => setWatermark({
                  density: value as ExportProfile['watermark']['density'] })} />
            </ExportCell>
            <ExportCell>
              <ExportNumberField label="Opacity" suffix="%" min={0}
                value={Math.round(watermark().opacity * 100)} disabled={disabled()}
                onChange={percent => setWatermark({
                  opacity: Math.min(100, Math.max(0, percent)) / 100 })} />
            </ExportCell>
          </ExportRow>
          <ExportRow>
            <ExportCell>
              <ExportNumberField label="Size" suffix="mm" min={1} value={watermark().size}
                disabled={disabled()} onChange={size => setWatermark({ size })} />
            </ExportCell>
            <ExportCell>
              <ExportTextField label="Color" value={watermark().color}
                placeholder="#808080" disabled={disabled()}
                onChange={color => setWatermark({ color })} />
            </ExportCell>
          </ExportRow>
        </View>
      ) : null}

      <ExportSectionTitle title="Output" />
      <ExportTextField label="Output directory" value={profile().output.directory}
        placeholder="Output directory" disabled={disabled()}
        onChange={directory => update({ output: { ...profile().output, directory } })} />
      <ExportRow>
        <ExportCell>
          <ExportSelectField label="Conflict" value={profile().output.conflict}
            options={CONFLICT_OPTIONS} disabled={disabled()}
            onChange={value => update({ output: { ...profile().output,
              conflict: value as ExportProfile['output']['conflict'] } })} />
        </ExportCell>
        <ExportCell>
          <ExportSelectField label="On error" value={profile().errorPolicy}
            options={ERROR_POLICY_OPTIONS} disabled={disabled()}
            onChange={value => update({
              errorPolicy: value as ExportProfile['errorPolicy'] })} />
        </ExportCell>
        <ExportCell>
          <ExportSwitchField label="Open folder" checked={profile().output.openFolder}
            disabled={disabled()}
            onChange={openFolder => update({ output: { ...profile().output, openFolder } })} />
        </ExportCell>
      </ExportRow>
    </View>
  );
}
