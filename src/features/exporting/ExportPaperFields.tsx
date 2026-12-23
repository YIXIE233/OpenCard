import { signal, View } from 'nsh';
import { OcText } from '../../components/base/OcText';
import { OcOptionGroup } from '../../components/standard/OcOptionGroup';
import { useOcTheme } from '../../theme/ThemeProvider';
import {
  ExportCell,
  ExportNumberField,
  ExportRow,
  ExportSectionTitle,
  ExportSelectField,
  ExportSwitchField,
  ExportTextField,
} from './ExportFields';
import {
  paperSizeLabel,
  resolveOrientation,
  withOrientationMode,
  withPaperSize,
  withRegion,
} from './exportModel';
import type {
  ExportFaces,
  ExportPageRegion,
  ExportPaper,
  ExportRegion,
} from './exportTypes';
import {
  createExportRegion,
  EXPORT_PAGE_REGIONS,
  EXPORT_PAPER_SIZES,
  EXPORT_REGION_LABELS,
} from './exportTypes';

export interface ExportPaperFieldsProps {
  paper: ExportPaper;
  faces: ExportFaces;
  disabled?: boolean;
  onChange: (paper: ExportPaper) => void;
}

const PAPER_OPTIONS = [
  ...Object.keys(EXPORT_PAPER_SIZES).map(value => ({
    value,
    label: paperSizeLabel(value as keyof typeof EXPORT_PAPER_SIZES),
  })),
  { value: 'custom', label: 'Custom' },
];

const PLACEMENT_OPTIONS = [
  { value: 'center', label: 'Centered' },
  { value: 'top-left', label: 'Top left' },
  { value: 'distribute', label: 'Distributed' },
];

const DUPLEX_OPTIONS = [
  { value: 'none', label: 'Not aligned, in sequence' },
  { value: 'long-edge', label: 'Flip on long edge' },
  { value: 'short-edge', label: 'Flip on short edge' },
];

const REGION_OPTIONS = EXPORT_PAGE_REGIONS.map(region => ({
  value: region,
  label: EXPORT_REGION_LABELS[region] + ' (' + region + ')',
}));

const ALIGN_OPTIONS = [
  { value: 'start', label: 'Start' },
  { value: 'center', label: 'Center' },
  { value: 'end', label: 'End' },
  { value: 'justify', label: 'Justify' },
];

const VALIGN_OPTIONS = [
  { value: 'top', label: 'Top' },
  { value: 'center', label: 'Center' },
  { value: 'bottom', label: 'Bottom' },
];

const ORIENTATION_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'portrait', label: 'Portrait' },
  { value: 'landscape', label: 'Landscape' },
];

export function ExportPaperFields(props: ExportPaperFieldsProps) {
  const theme = useOcTheme();
  const regionKey = signal<ExportPageRegion>('cb');
  const paper = () => props.paper;
  const set = (patch: Partial<ExportPaper>) => props.onChange({ ...paper(), ...patch });
  const region = (): ExportRegion =>
    paper().regions[regionKey()] ?? createExportRegion(regionKey());
  const setRegion = (patch: Partial<ExportRegion>) =>
    props.onChange(withRegion(paper(), regionKey(), patch));
  const orientationValue = () =>
    paper().orientationMode === 'auto' ? 'auto' : paper().orientation;
  const distribute = () => paper().placement === 'distribute';
  return (
    <View style={{ gap: theme.number('space-md'), minWidth: 0 }}>
      <ExportSectionTitle title="Paper and layout (mm)" />
      <ExportRow>
        <ExportCell>
          <ExportSelectField
            label="Paper"
            value={paper().size}
            options={PAPER_OPTIONS}
            disabled={props.disabled}
            onChange={value => props.onChange(
              withPaperSize(paper(), value as ExportPaper['size']),
            )}
          />
        </ExportCell>
        <ExportCell>
          <View style={{ gap: theme.number('space-2xs') }}>
            <OcText size="sm" tone="muted">Orientation</OcText>
            <OcOptionGroup
              accessibilityLabel="Orientation"
              options={ORIENTATION_OPTIONS}
              value={orientationValue()}
              disabled={props.disabled}
              onChange={value => props.onChange(
                withOrientationMode(paper(), value as 'auto' | 'portrait' | 'landscape'),
              )}
            />
            <OcText size="xs" tone="subtle">
              {'Effective: ' + resolveOrientation(paper())}
            </OcText>
          </View>
        </ExportCell>
      </ExportRow>
      {paper().size === 'custom' ? (
        <ExportRow>
          <ExportCell>
            <ExportNumberField label="Width" suffix="mm" min={1} value={paper().width}
              disabled={props.disabled} onChange={width => set({ width })} />
          </ExportCell>
          <ExportCell>
            <ExportNumberField label="Height" suffix="mm" min={1} value={paper().height}
              disabled={props.disabled} onChange={height => set({ height })} />
          </ExportCell>
        </ExportRow>
      ) : null}
      <ExportRow>
        <ExportCell>
          <ExportNumberField label="Top margin" suffix="mm" value={paper().marginTop}
            disabled={props.disabled} onChange={marginTop => set({ marginTop })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label="Right margin" suffix="mm" value={paper().marginRight}
            disabled={props.disabled} onChange={marginRight => set({ marginRight })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label="Bottom margin" suffix="mm" value={paper().marginBottom}
            disabled={props.disabled} onChange={marginBottom => set({ marginBottom })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label="Left margin" suffix="mm" value={paper().marginLeft}
            disabled={props.disabled} onChange={marginLeft => set({ marginLeft })} />
        </ExportCell>
      </ExportRow>
      <ExportRow>
        <ExportCell>
          <ExportNumberField label="Gap X" suffix="mm" value={paper().gapX}
            disabled={props.disabled || distribute()}
            hint={distribute() ? 'Distributed placement ignores gaps' : undefined}
            onChange={gapX => set({ gapX })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label="Gap Y" suffix="mm" value={paper().gapY}
            disabled={props.disabled || distribute()}
            onChange={gapY => set({ gapY })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label="Columns" value={paper().columns}
            hint="0 = automatic" disabled={props.disabled}
            onChange={columns => set({ columns: Math.floor(columns) })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label="Rows" value={paper().rows}
            hint="0 = automatic" disabled={props.disabled}
            onChange={rows => set({ rows: Math.floor(rows) })} />
        </ExportCell>
      </ExportRow>
      <ExportRow>
        <ExportCell>
          <ExportSelectField
            label="Position"
            value={paper().placement}
            options={PLACEMENT_OPTIONS}
            disabled={props.disabled}
            onChange={value => {
              const placement = value as ExportPaper['placement'];
              set(placement === 'distribute'
                ? { placement, gapX: 0, gapY: 0 } : { placement });
            }}
          />
        </ExportCell>
        <ExportCell>
          {props.faces === 'both' ? (
            <ExportSelectField
              label="Duplex"
              value={paper().duplex}
              options={DUPLEX_OPTIONS}
              disabled={props.disabled}
              onChange={value => set({ duplex: value as ExportPaper['duplex'] })}
            />
          ) : (
            <OcText size="sm" tone="muted">
              Duplex applies when both faces are exported.
            </OcText>
          )}
        </ExportCell>
        <ExportCell>
          <ExportSwitchField
            label="Crop marks"
            checked={paper().cropMarks}
            disabled={props.disabled}
            onChange={cropMarks => set({ cropMarks })}
          />
        </ExportCell>
      </ExportRow>
      <ExportSectionTitle title="Page overlays" />
      <ExportRow>
        <ExportCell>
          <ExportSelectField
            label="Region"
            value={regionKey()}
            options={REGION_OPTIONS}
            disabled={props.disabled}
            onChange={value => regionKey.set(value as ExportPageRegion)}
          />
        </ExportCell>
        <ExportCell>
          <ExportSelectField
            label="Horizontal"
            value={region().textAlign}
            options={ALIGN_OPTIONS}
            disabled={props.disabled}
            onChange={value => setRegion({ textAlign: value as ExportRegion['textAlign'] })}
          />
        </ExportCell>
        <ExportCell>
          <ExportSelectField
            label="Vertical"
            value={region().verticalAlign}
            options={VALIGN_OPTIONS}
            disabled={props.disabled}
            onChange={value => setRegion({ verticalAlign: value as ExportRegion['verticalAlign'] })}
          />
        </ExportCell>
      </ExportRow>
      <ExportTextField
        label="Region content"
        value={region().content}
        placeholder="Page overlay text, e.g. {{page}} / {{pages}}"
        disabled={props.disabled}
        multiline
        onChange={content => setRegion({ content })}
      />
    </View>
  );
}
