import { View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcTransposedGrid } from './OcTransposedGrid';
import type { OcTransposedGridProps } from './OcTransposedGrid';

export function CdeBottomTableDrawer(props: OcTransposedGridProps) {
  const theme = useOcTheme();
  return <View testID="cde-drawer" style={{ flex: 1, minHeight: 0 }}>
    <OcTransposedGrid {...props} rowSizes={{
      normal: theme.number('table-row-height'), expanded: theme.number('property-row-expanded-height'),
    }} />
  </View>;
}
