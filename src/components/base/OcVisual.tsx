import { Image, View } from 'nsh';
import type { ViewProps } from 'nsh';
import { OcIcon } from './OcIcon';
import type { IconTone, OcIconSize } from './OcIcon';
import type { OcViewProps } from './control';

export type OcVisual =
  | { type: 'icon'; icon: string; iconTone?: IconTone; label?: string }
  | { type: 'style'; style: ViewProps['style']; label?: string }
  | { type: 'image'; src: string; label?: string };
export interface OcVisualProps extends Omit<OcViewProps, 'ref'> {
  visual: OcVisual;
  size?: OcIconSize | number;
  label?: string;
  onImageError?: () => void;
}

export function OcVisual(props: OcVisualProps) {
  const label = () => props.visual.label ?? props.label ?? props.accessibilityLabel;
  return <>
    {props.visual.type === 'icon' && <OcIcon
      name={props.visual.icon} tone={props.visual.iconTone} size={props.size}
      style={props.style} testID={props.testID} accessibilityLabel={label()}
    />}
    {props.visual.type === 'style' && <View
      testID={props.testID} accessibilityLabel={label()} style={[props.visual.style, props.style]}
    />}
    {props.visual.type === 'image' && <Image
      testID={props.testID} accessibilityLabel={label()} src={props.visual.src}
      onError={props.onImageError} style={props.style}
    />}
  </>;
}
