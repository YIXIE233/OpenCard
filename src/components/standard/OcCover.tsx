import { signal, View } from 'nsh';
import { OcNativeCover } from 'opencard-native';
import type { OcIconSize } from '../base/OcIcon';
import type { OcViewProps } from '../base/control';
import { OcVisual } from '../base/OcVisual';
import type { OcNode } from './ocNode';

export interface OcCoverProps extends OcViewProps {
  visual?: OcNode['cover'] | null;
  label?: string;
  size?: OcIconSize;
}

// Fills the caller's box. Image/style visuals cover it (contain when fit says
// so); icons keep their own size, centered. A failed image source hides only
// that source; a new src retries automatically.
export function OcCover(props: OcCoverProps) {
  const brokenSrc = signal<string | null>(null);
  const displayed = () => {
    const visual = props.visual ?? null;
    if (!visual) return null;
    if (visual.type === 'image' && visual.src === brokenSrc()) return null;
    return visual;
  };
  const visual = () => {
    const v = displayed();
    if (!v || v.type === 'frame') return null;
    if (v.type === 'icon') return v;
    return v.type === 'image' ? { type: 'image' as const, src: v.src, label: v.label }
      : { type: 'style' as const, style: v.style, label: v.label };
  };
  const fill = () => {
    const v = displayed();
    return v?.type === 'image' || v?.type === 'style';
  };
  const fit = () => { const v = displayed(); return v?.type === 'image' && v.fit === 'contain' ? 'contain' : 'cover'; };
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel ?? props.label}
    ref={props.ref} style={[{
      width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    }, props.style]}>
    {props.visual?.type === 'frame' ? <OcNativeCover testID="native-cover" frame={props.visual.frame} /> :
      visual() ? <OcVisual visual={visual()!} label={props.label} size={props.size ?? 'lg'}
      onImageError={() => { if (props.visual?.type === 'image') brokenSrc.set(props.visual.src); }}
      style={fill() ? { width: '100%', height: '100%', objectFit: fit() } : undefined} /> : null}
  </View>;
}
