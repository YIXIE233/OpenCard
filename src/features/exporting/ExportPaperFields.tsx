import { signal, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { exportLabel, msg } from './exportMessages';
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
} from './exportTypes';

export interface ExportPaperFieldsProps {
  paper: ExportPaper;
  faces: ExportFaces;
  disabled?: boolean;
  onChange: (paper: ExportPaper) => void;
}

const PAPER_OPTIONS = () => [
  ...Object.keys(EXPORT_PAPER_SIZES).map(value => ({
    value,
    label: paperSizeLabel(value as keyof typeof EXPORT_PAPER_SIZES),
  })),
  { value: 'custom', label: msg('paper.custom') },
];

const PLACEMENT_OPTIONS = () => [
  { value: 'center', label: msg('paper.placementCenter') },
  { value: 'top-left', label: msg('paper.placementTopLeft') },
  { value: 'distribute', label: msg('paper.placementDistribute') },
];

const DUPLEX_OPTIONS = () => [
  { value: 'none', label: msg('paper.duplexNone') },
  { value: 'long-edge', label: msg('paper.duplexLongEdge') },
  { value: 'short-edge', label: msg('paper.duplexShortEdge') },
];

const REGION_OPTIONS = () => EXPORT_PAGE_REGIONS.map(region => ({
  value: region,
  label: exportLabel(region) + ' (' + region + ')',
}));

const ALIGN_OPTIONS = () => [
  { value: 'start', label: t('propertyEditor.richText.alignLeft') },
  { value: 'center', label: t('propertyEditor.richText.alignCenter') },
  { value: 'end', label: t('propertyEditor.richText.alignRight') },
  { value: 'justify', label: t('propertyEditor.richText.alignJustify') },
];

const VALIGN_OPTIONS = () => [
  { value: 'top', label: exportLabel('top') },
  { value: 'center', label: exportLabel('center') },
  { value: 'bottom', label: exportLabel('bottom') },
];

const ORIENTATION_OPTIONS = () => [
  { value: 'auto', label: exportLabel('auto') },
  { value: 'portrait', label: msg('paper.portrait') },
  { value: 'landscape', label: msg('paper.landscape') },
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
      <ExportSectionTitle title={msg('paper.title')} />
      <ExportRow>
        <ExportCell>
          <ExportSelectField
            label={msg('paper.size')}
            value={paper().size}
            options={PAPER_OPTIONS()}
            disabled={props.disabled}
            onChange={value => props.onChange(
              withPaperSize(paper(), value as ExportPaper['size']),
            )}
          />
        </ExportCell>
        <ExportCell>
          <View style={{ gap: theme.number('space-2xs') }}>
            <OcText size="sm" tone="muted">{msg('paper.orientation')}</OcText>
            <OcOptionGroup
              accessibilityLabel={msg('paper.orientation')}
              options={ORIENTATION_OPTIONS()}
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
            <ExportNumberField label={msg('paper.width')} suffix="mm" min={1} value={paper().width}
              disabled={props.disabled} onChange={width => set({ width })} />
          </ExportCell>
          <ExportCell>
            <ExportNumberField label={msg('paper.height')} suffix="mm" min={1} value={paper().height}
              disabled={props.disabled} onChange={height => set({ height })} />
          </ExportCell>
        </ExportRow>
      ) : null}
      <ExportRow>
        <ExportCell>
          <ExportNumberField label={msg('paper.marginTop')} suffix="mm" value={paper().marginTop}
            disabled={props.disabled} onChange={marginTop => set({ marginTop })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label={msg('paper.marginRight')} suffix="mm" value={paper().marginRight}
            disabled={props.disabled} onChange={marginRight => set({ marginRight })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label={msg('paper.marginBottom')} suffix="mm" value={paper().marginBottom}
            disabled={props.disabled} onChange={marginBottom => set({ marginBottom })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label={msg('paper.marginLeft')} suffix="mm" value={paper().marginLeft}
            disabled={props.disabled} onChange={marginLeft => set({ marginLeft })} />
        </ExportCell>
      </ExportRow>
      <ExportRow>
        <ExportCell>
          <ExportNumberField label={msg('paper.gapX')} suffix="mm" value={paper().gapX}
            disabled={props.disabled || distribute()}
            hint={distribute() ? exportLabel('autoGap') : undefined}
            onChange={gapX => set({ gapX })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label={msg('paper.gapY')} suffix="mm" value={paper().gapY}
            disabled={props.disabled || distribute()}
            onChange={gapY => set({ gapY })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label={msg('paper.columns')} value={paper().columns}
            hint={exportLabel('autoHint')} disabled={props.disabled}
            onChange={columns => set({ columns: Math.floor(columns) })} />
        </ExportCell>
        <ExportCell>
          <ExportNumberField label={msg('paper.rows')} value={paper().rows}
            hint={exportLabel('autoHint')} disabled={props.disabled}
            onChange={rows => set({ rows: Math.floor(rows) })} />
        </ExportCell>
      </ExportRow>
      <ExportRow>
        <ExportCell>
          <ExportSelectField
            label={msg('paper.placement')}
            value={paper().placement}
            options={PLACEMENT_OPTIONS()}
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
              label={msg('paper.duplex')}
              value={paper().duplex}
              options={DUPLEX_OPTIONS()}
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
            label={msg('paper.cropMarks')}
            checked={paper().cropMarks}
            disabled={props.disabled}
            onChange={cropMarks => set({ cropMarks })}
          />
        </ExportCell>
      </ExportRow>
      <ExportSectionTitle title={msg('sections.pageInfo')} />
      <ExportRow>
        <ExportCell>
          <ExportSelectField
            label={msg('pageRegion')}
            value={regionKey()}
            options={REGION_OPTIONS()}
            disabled={props.disabled}
            onChange={value => regionKey.set(value as ExportPageRegion)}
          />
        </ExportCell>
        <ExportCell>
          <ExportSelectField
            label={msg('pageRegionTextAlign')}
            value={region().textAlign}
            options={ALIGN_OPTIONS()}
            disabled={props.disabled}
            onChange={value => setRegion({ textAlign: value as ExportRegion['textAlign'] })}
          />
        </ExportCell>
        <ExportCell>
          <ExportSelectField
            label={msg('pageRegionVerticalAlign')}
            value={region().verticalAlign}
            options={VALIGN_OPTIONS()}
            disabled={props.disabled}
            onChange={value => setRegion({ verticalAlign: value as ExportRegion['verticalAlign'] })}
          />
        </ExportCell>
      </ExportRow>
      <ExportTextField
        label={msg('pageRegionContent')}
        value={region().content}
        placeholder={exportLabel('regionHint')}
        disabled={props.disabled}
        multiline
        onChange={content => setRegion({ content })}
      />
    </View>
  );
}
