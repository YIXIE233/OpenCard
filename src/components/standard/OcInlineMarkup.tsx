import { Text, View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcIcon } from '../base/OcIcon';
import { OcKey } from './OcKey';
import { parseInlineMarkup } from './inlineMarkup';
import type { InlineMarkupNode } from './inlineMarkup';
export interface OcInlineMarkupProps extends OcViewProps {
  source: string;
  isKnownIcon?: (name: string) => boolean;
}
export function OcInlineMarkup(props: OcInlineMarkupProps) {
  const theme = useOcTheme();
  const render = (n: InlineMarkupNode) => {
    if (n.type === 'text') return <Text>{n.value}</Text>;
    if (n.type === 'strong') return <Text style={{ fontWeight: 'bold' }}>{n.value}</Text>;
    if (n.type === 'emphasis') return <Text style={{ fontStyle: 'italic' }}>{n.value}</Text>;
    if (n.type === 'code') return <Text style={{
      fontFamily: theme.token('font-mono'), backgroundColor: theme.color('bg-hover'),
      borderRadius: theme.number('radius-control'),
    }}>{n.value}</Text>;
    if (n.type === 'key') return <OcKey>{n.value}</OcKey>;
    if (n.type === 'break') return <Text>{'\n'}</Text>;
    return <OcIcon name={n.reference} size="sm" />;
  };
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
    style={[{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }, props.style]}>
    {parseInlineMarkup(props.source, props.isKnownIcon).map(render)}
  </View>;
}
