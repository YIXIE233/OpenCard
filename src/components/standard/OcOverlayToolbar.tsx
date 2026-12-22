import { OcPanel } from '../base/OcPanel';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcActionBar } from './OcActionBar';
import type { OcRenderMenu } from './OcActionMenu';
import type { OcActionBarItem, OcActionChangePayload, OcActionSelectPayload } from './actionTypes';

export interface OcOverlayToolbarProps extends OcViewProps {
  items: readonly OcActionBarItem[];
  orientation?: 'horizontal' | 'vertical';
  label?: string;
  onSelect?: (payload: OcActionSelectPayload) => void;
  onChange?: (payload: OcActionChangePayload) => void;
  renderMenu?: OcRenderMenu;
}
export function OcOverlayToolbar(props: OcOverlayToolbarProps) {
  const theme = useOcTheme();
  return (
    <OcPanel tone="glass" padding="2" testID={props.testID}
      accessibilityLabel={props.accessibilityLabel} style={[{ zIndex: theme.number('z-overlay-toolbar') }, props.style]}>
      <OcActionBar items={props.items} orientation={props.orientation ?? 'horizontal'} overflow="none"
        accessibilityLabel={props.label} onSelect={props.onSelect} onChange={props.onChange}
        renderMenu={props.renderMenu} />
    </OcPanel>
  );
}
