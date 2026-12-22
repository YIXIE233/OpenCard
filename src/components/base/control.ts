import type { ViewProps } from 'nsh';
import type { OcTheme } from '../../theme/ThemeProvider';

export type OcSize = 'sm' | 'md' | 'lg';
export type OcViewProps = Pick<ViewProps, 'testID' | 'style' | 'accessibilityLabel' | 'ref'>;
export const controlHeight = (theme: OcTheme, size: OcSize = 'md') => theme.number(`size-${size}`);
export const controlFont = (size: OcSize = 'md') => size === 'md' ? 'base' : size;
