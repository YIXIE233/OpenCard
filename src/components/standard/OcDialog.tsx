import { effect, Scroll, View } from 'nsh';
import { Dialog } from 'nsh/base';
import type { JSX, KeyEvent } from 'nsh';
import { registerDialogRoot } from '../../foundation/overlayScope';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcToken } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';
import { OcDialogLayout } from './OcDialogLayout';
import type { OcDialogSize } from './OcDialogLayout';

export type OcDialogHeightPreset = 'sm' | 'md' | 'lg' | 'workspace';

export interface OcDialogProps extends OcViewProps {
  open: boolean;
  title: string;
  description?: string;
  as?: 'section' | 'form';
  size?: OcDialogSize;
  heightMode?: 'content' | 'fixed';
  height?: OcDialogHeightPreset;
  minHeight?: OcDialogHeightPreset;
  padded?: boolean;
  scrollable?: boolean;
  dismissible?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  sidebar?: boolean;
  sidebarTitle?: string;
  sidebarTooltip?: string;
  sidebarContent?: JSX.Element;
  header?: JSX.Element;
  footer?: JSX.Element;
  footerStart?: JSX.Element;
  onRequestClose?: () => void;
  onSubmit?: () => void;
  children?: JSX.Element;
}

let dialogSeq = 0;

export function OcDialog(props: OcDialogProps) {
  const theme = useOcTheme();
  const id = 'oc-dialog-' + (++dialogSeq);

  const requestClose = () => {
    if (props.dismissible === false) return;
    props.onRequestClose?.();
  };

  effect(() => {
    if (!props.open) return;
    // Dialog owns the native focus trap and restores the actual opener on close.
    return registerDialogRoot(id, {
      blockShortcuts: true,
      onEscape: () => { if (props.closeOnEscape !== false) requestClose(); },
    });
  });

  const padded = props.padded !== false;
  const pad = padded ? theme.number('space-lg') : 0;
  const heightStyle = () => {
    if ((props.heightMode ?? 'content') === 'fixed') {
      return { height: theme.number(('dialog-height-' + (props.height ?? 'md')) as OcToken) };
    }
    return props.minHeight
      ? { minHeight: theme.number(('dialog-height-' + props.minHeight) as OcToken) }
      : {};
  };

  const onPanelKeyDown = (e: KeyEvent) => {
    if (props.as === 'form' && e.key === 'Enter') props.onSubmit?.();
  };

  const panel = () => (
    <View
      ref={props.ref}
      onKeyDown={onPanelKeyDown}
      style={[{
        width: '100%', flexDirection: 'column', overflow: 'hidden',
        backgroundColor: theme.color('bg-surface'),
        borderWidth: hairline(), borderColor: theme.color('border-default'),
        borderRadius: theme.number('radius-surface'),
        boxShadow: theme.token('shadow-lg'),
        maxHeight: theme.number('dialog-max-height'),
        ...heightStyle(),
      }, props.style]}
    >
      <View style={{ paddingHorizontal: pad, paddingTop: pad }}>
        {props.header ?? (
          <View>
            <OcText size="lg" bold>{props.title}</OcText>
            {props.description ? (
              <View style={{ marginTop: theme.number('space-2xs') }}>
                <OcText size="sm" tone="muted">{props.description}</OcText>
              </View>
            ) : null}
          </View>
        )}
      </View>
      {props.scrollable !== false ? (
        <Scroll style={{ flexShrink: 1, minHeight: 0 }} contentStyle={{ padding: pad }}>
          {props.children}
        </Scroll>
      ) : (
        <View style={{ padding: pad, flexShrink: 1, minHeight: 0 }}>{props.children}</View>
      )}
      {props.footer || props.footerStart ? (
        <View style={{
          flexDirection: 'row', alignItems: 'center',
          justifyContent: props.footerStart ? 'space-between' : 'flex-end',
          gap: theme.number('space-sm'),
          padding: pad,
          borderTopWidth: hairline(), borderTopColor: theme.staticColor('border-muted'),
        }}>
          {props.footerStart ? <View>{props.footerStart}</View> : null}
          {props.footer}
        </View>
      ) : null}
    </View>
  );

  return (
    <Dialog
      open={props.open} testID={props.testID} accessibilityLabel={props.title} accessibilityDescription={props.description}
      autoFocus animation={theme.reduced() ? 'none' : 'fade'}
      closeOnEscape={props.dismissible !== false && props.closeOnEscape !== false}
      closeOnBackdropPress={props.dismissible !== false && !!props.closeOnBackdrop}
      closeOnSwipe={false} onOpenChange={event => { if (!event.open) requestClose(); }}
      backdropStyle={{ backgroundColor: theme.color('bg-modal-backdrop') }}
      style={{ alignSelf: 'center', maxWidth: '100%', padding: theme.number('space-lg'), zIndex: theme.number('z-modal') }}
    >
        <OcDialogLayout
          size={props.size ?? 'md'}
          sidebar={props.sidebar}
          label={props.sidebarTitle || props.title}
          tooltip={props.sidebarTooltip}
          sidebarContent={props.sidebarContent}
        >
          {panel()}
        </OcDialogLayout>
    </Dialog>
  );
}
