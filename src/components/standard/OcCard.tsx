import { signal, View } from 'nsh';
import type { InputRef, JSX } from 'nsh';
import { Menu } from 'nsh/desktop';
import type { MenuItem } from 'nsh/desktop';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcGlassSurface } from '../base/OcGlassSurface';
import type { OcViewProps } from '../base/control';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcBar } from './OcBar';
import { actionChildren } from './actionTypes';
import type { OcActionDefinition, OcActionMenuEntry } from './actionTypes';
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
  children?: JSX.Element;
}

function toMenuItems(
  entries: readonly OcActionMenuEntry[], onAction: (key: string) => void,
): MenuItem[] {
  const items: MenuItem[] = [];
  for (const entry of entries) {
    if (entry.type === 'divider') { items.push({ type: 'separator' }); continue; }
    const children = actionChildren(entry);
    items.push({
      label: entry.title ?? entry.key,
      disabled: entry.disabled,
      checked: entry.active,
      ...(children.length ? { submenu: toMenuItems(children, onAction) }
        : { onSelect: () => onAction(entry.key) }),
    });
  }
  return items;
}

// Structured container with optional header (icon + title + actions) and an
// optional header filter field. `filterable: 'open'` starts expanded.
export function OcCard(props: OcCardProps) {
  const theme = useOcTheme();
  const draft = signal<string | null>(props.filterable === 'open' ? '' : null);
  let inputRef: InputRef | null = null;
  const hasHeader = () => Boolean(props.title || props.icon || props.filterable || props.actions?.length);
  const variant = () => props.variant ?? 'surface';
  const openFilter = () => { draft.set(''); inputRef?.focus(); };
  const blurFilter = () => { if (!draft()) draft.set(null); };
  const changeFilter = (value: string) => { draft.set(value); props.onFilter?.(value); };
  const selectAction = (key: string) => {
    if (key === '__oc-filter__') { openFilter(); return; }
    props.onAction?.({ key });
  };
  const openSubmenu = (action: OcActionDefinition) => {
    void Menu.popup(toMenuItems(actionChildren(action), k => selectAction(k)));
  };
  const background = () => variant() === 'surface' ? theme.color('bg-surface') : 'transparent';
  const border = () => variant() === 'plain' ? undefined
    : theme.color(variant() === 'glass' ? 'border-muted' : 'border-default');
  const headerAppend = () => <View style={{
    flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
  }}>
    {props.filterable ? (draft() === null
      ? <OcButton variant="ghost" size="sm" iconOnly icon="mdiMagnify" label={t('app.menu.filter')}
        accessibilityLabel={t('app.menu.filter')} onPress={() => openFilter()} />
      : <OcFieldInput ref={(node: InputRef | null) => { inputRef = node; if (node) node.focus(); }}
        value={draft() ?? ''} placeholder={t('app.menu.filter')} fullWidth={false}
        onChange={changeFilter} onBlur={blurFilter}
        style={{ width: 16 * theme.number('size-sm') }} />) : null}
    {(props.actions ?? []).map(action => <OcButton variant="ghost" size="sm"
      iconOnly={Boolean(action.icon)} icon={action.icon} iconTone={action.iconTone}
      label={action.title ?? action.key} disabled={action.disabled} active={action.active}
      accessibilityLabel={action.title ?? action.key}
      onPress={() => actionChildren(action).length ? openSubmenu(action) : selectAction(action.key)} />)}
  </View>;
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
