import { Canvas } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { pxPerMm } from './cameraMath';

export function DotGrid(props: { spacing: number; size: { width: number; height: number }; testID?: string }) {
  const theme = useOcTheme();
  return <Canvas testID={props.testID ?? 'cde-dot-grid'}
    style={{ position: 'absolute', width: '100%', height: '100%', pointerEvents: 'none' }}
    draw={ctx => {
      if (!(props.spacing > 0)) return;
      // Fixed screen-mm pattern, independent of the active camera.
      const step = props.spacing * pxPerMm(1);
      ctx.fillStyle = theme.color('fg-subtle', 0.38);
      for (let y = 0; y <= props.size.height; y += step) {
        for (let x = 0; x <= props.size.width; x += step) ctx.fillRect(x - 1, y - 1, 2, 2);
      }
    }} />;
}
