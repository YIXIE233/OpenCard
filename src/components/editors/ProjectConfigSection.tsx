import { View } from 'nsh';
import type { JSX } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';

export interface ProjectConfigSectionProps {
  sectionId: string;
  heading: string;
  description?: string;
  collapsed?: boolean;
  expandLabel: string;
  collapseLabel: string;
  sectionIndent?: 'none' | 'single';
  contentIndent?: 'none' | 'single';
  headingActions?: JSX.Element;
  actions?: JSX.Element;
  onToggle?: (collapsed: boolean) => void;
  children?: JSX.Element;
}

// Collapsible settings section. The heading row is the toggle button; the
// chevron rotates via transform instead of swapping icons. Collapsed
// content unmounts so hidden controls stay out of the tree.
export function ProjectConfigSection(props: ProjectConfigSectionProps) {
  const theme = useOcTheme();
  const collapsed = () => !!props.collapsed;
  const toggle = () => props.onToggle?.(!collapsed());
  const indent = (kind: 'none' | 'single' | undefined) => (
    kind === 'single' ? theme.number('space-lg') : 0
  );
  return (
    <View style={{ paddingLeft: indent(props.sectionIndent) }}>
      <View style={{
        flexDirection: 'row', alignItems: 'center',
        gap: theme.number('space-xs'), paddingVertical: theme.number('space-xs'),
      }}>
        <View
          testID={props.sectionId + '-heading'}
          role="button"
          focusable
          accessibilityLabel={collapsed() ? props.expandLabel : props.collapseLabel}
          accessibilityState={{ expanded: !collapsed() }}
          onPress={toggle}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') toggle();
          }}
          style={{
            flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0,
            gap: theme.number('space-xs'),
          }}
        >
          <View style={{ transform: [{ rotate: collapsed() ? '0deg' : '90deg' }] }}>
            <OcIcon name="mdiChevronRight" tone="muted" />
          </View>
          <OcText size="base" bold truncate>{props.heading}</OcText>
        </View>
        {props.headingActions ?? null}
      </View>
      {collapsed() ? null : (
        <View
          testID={props.sectionId + '-content'}
          style={{ paddingLeft: indent(props.contentIndent), paddingBottom: theme.number('space-sm') }}
        >
          {props.description ? (
            <View style={{ paddingBottom: theme.number('space-xs') }}>
              <OcText size="sm" tone="muted">{props.description}</OcText>
            </View>
          ) : null}
          <View style={{ gap: theme.number('space-sm') }}>{props.children}</View>
          {props.actions ? (
            <View style={{
              flexDirection: 'row', gap: theme.number('space-sm'),
              paddingTop: theme.number('space-sm'),
            }}>
              {props.actions}
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}
