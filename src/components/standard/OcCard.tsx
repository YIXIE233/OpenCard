import { signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcGlassSurface } from '../base/OcGlassSurface';
import type { OcViewProps } from '../base/control';
import { OcActionBar } from './OcActionBar';
import { OcBar } from './OcBar';
import type { OcActionDefinition, OcActionBarItem } from './actionTypes';
import { t } from '../../foundation/i18n';

export type OcCardAction = OcActionDefinition;
export interface OcCardProps extends OcViewProps {
  title?: string;
  icon?: string;
  variant?: 'plain' | 'surface' | 'glass';
  actions?: readonly OcCardAction[];
  filterable?: boolean | 'open';
  fill?: boolean;
  padding?: boolean;
  onAction?: (payload: { key: string }) => void;
  onFilter?: (query: string) => void;
  registerClearFilter?: (clear: () => void) => void;
  children?: JSX.Element;
}

// Structured container with optional header (icon + title + actions) and an
// optional header filter field. `filterable: 'open'` starts expanded.
export function OcCard(props: OcCardProps) {
  const theme = useOcTheme();
  const draft = signal<string | null>(props.filterable === 'open' ? '' : null);
  props.registerClearFilter?.(() => { draft.set(null); props.onFilter?.(''); });
  const hasHeader = () => Boolean(props.title || props.icon || props.filterable || props.actions?.length);
  const variant = () => props.variant ?? 'surface';
  const blurFilter = () => { if (!draft()) draft.set(null); };
  const changeFilter = (value: string) => { draft.set(value); props.onFilter?.(value); };
  const selectAction = (key: string) => {
    if (key === '__oc-filter__') { draft.set(''); return; }
    props.onAction?.({ key });
  };
  const items = (): readonly OcActionBarItem[] => {
    const actions = props.actions ?? [];
    if (!props.filterable) return actions;
    const title = t('app.menu.filter');
    const key = '__oc-filter__';
    const filter: OcActionBarItem = draft() === null
      ? { key, title, icon: 'mdiMagnify', alwaysVisible: true }
      : { type: 'input', key, title, value: draft() ?? '', placeholder: title, width: 16, live: true, autofocus: true };
    return [filter, ...actions];
  };
  const background = () => variant() === 'surface' ? theme.color('bg-surface') : 'transparent';
  const border = () => variant() === 'plain' ? undefined
    : theme.color(variant() === 'glass' ? 'border-muted' : 'border-default');
  const headerAppend = () => <OcActionBar items={items()} onSelect={p => selectAction(p.key)}
    onChange={p => changeFilter(p.value)} onBlur={blurFilter} />;
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
    style={[{
      minWidth: 0, minHeight: 0, flexDirection: 'column', overflow: 'hidden',
      borderRadius: theme.number('radius-control'),
      borderWidth: variant() === 'plain' ? 0 : hairline(), borderColor: border(),
      backgroundColor: background(),
      boxShadow: variant() === 'glass' ? theme.token('shadow-md') : undefined,
      width: props.fill ? '100%' : undefined, height: props.fill ? '100%' : undefined,
    }, props.style]}>
    {variant() === 'glass' && <OcGlassSurface radius={theme.number('radius-control')}
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, pointerEvents: 'none' }} />}
    {hasHeader() ? <View style={{ borderBottomWidth: hairline(), borderBottomColor: theme.staticColor('border-muted') }}>
      <OcBar icon={props.icon} title={props.title} append={headerAppend()} />
    </View> : null}
    <View style={{
      minWidth: 0, minHeight: 0, flex: 1, flexDirection: 'column',
      padding: props.padding === false ? 0 : theme.number('space-sm'),
    }}>{props.children}</View>
  </View>;
}
