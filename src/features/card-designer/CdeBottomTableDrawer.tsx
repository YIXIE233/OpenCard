import { signal, View } from 'nsh';
import { OcResizeHandle } from '../../components/standard/OcResizeHandle';
import { t } from '../../foundation/i18n';
import { OcTransposedGrid } from './OcTransposedGrid';
import type { OcTransposedGridProps } from './OcTransposedGrid';

export function CdeBottomTableDrawer(props: OcTransposedGridProps & { available: number }) {
  const requested = signal(312);
  const max = () => Math.max(150, props.available - 114);
  const height = () => Math.min(requested(), max());
  return <View testID="cde-drawer" style={{ height: height() }}>
    <OcResizeHandle label={t('cardDesigner.dataTable.title')} orientation="horizontal" direction="reverse"
      minimum={150} maximum={max()} value={height()} onUpdateValue={v => requested.set(v)} />
    <OcTransposedGrid ports={props.ports} readonly={props.readonly} registerApi={props.registerApi} />
  </View>;
}
