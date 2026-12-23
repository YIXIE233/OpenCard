import { signal, View } from 'nsh';
import { OcResizeHandle } from '../../components/standard/OcResizeHandle';
import { t } from '../../foundation/i18n';
import { OcTransposedGrid } from './OcTransposedGrid';
import type { OcTransposedGridProps } from './OcTransposedGrid';

export function CdeBottomTableDrawer(props: OcTransposedGridProps & { available: number; fullPage?: boolean }) {
  const requested = signal<number | null>(null);
  const max = () => Math.max(150, props.available - 114);
  const height = () => Math.min(requested() ?? (props.fullPage ? props.available / 2 : 312), max());
  return <View testID="cde-drawer" style={{ height: height() }}>
    <OcTransposedGrid ports={props.ports} readonly={props.readonly} registerApi={props.registerApi} fieldMenuMode={props.fieldMenuMode} />
    <OcResizeHandle label={t('cardDesigner.dataTable.title')} orientation="horizontal"
      minimum={150} maximum={max()} value={height()} onUpdateValue={v => requested.set(v)} />
  </View>;
}
