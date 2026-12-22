import type { ViewRef } from 'nsh';
import type { OcViewProps } from '../base/control';
import { OcAutocompleteList } from './OcAutocompleteList';
import type { OcAutocompleteItem } from './OcAutocompleteList';
import { OcOverlayMarker } from './OcOverlayMarker';
import type { OcOverlayAnchor } from './OcOverlayMarker';
type Accessor<T> = T | (() => T);
export interface OcCompletionListLike {
  id: string;
  items: Accessor<readonly OcAutocompleteItem[]>;
  control?: ViewRef | null | (() => ViewRef | null | undefined);
  open: Accessor<boolean>;
  activeKey: Accessor<string | null> | { value?: string | null; set?: (k: string | null) => void };
  close?: () => void; show?: () => void;
}
export interface OcCompletionPopupProps extends OcViewProps {
  list: OcCompletionListLike; anchor?: OcOverlayAnchor;
  onSelect?: (key: string) => void;
}
const read = <T,>(v: Accessor<T>): T => typeof v === 'function' ? (v as () => T)() : v;
export function OcCompletionPopup(props: OcCompletionPopupProps) {
  const list = () => props.list;
  const items = () => read(list().items);
  const isOpen = () => read(list().open as Accessor<boolean>);
  const activeKey = () => {
    const a = list().activeKey;
    return typeof a === 'function' ? a() : typeof a === 'string' ? a : a?.value ?? null;
  };
  const setActive = (k: string) => {
    const a = list().activeKey as { set?: (v: string | null) => void };
    a?.set?.(k);
  };
  const control = () => {
    const c = list().control;
    return typeof c === 'function' ? (c as () => ViewRef | null | undefined)() : c ?? null;
  };
  return <OcOverlayMarker testID={props.testID} ref={props.ref} accessibilityLabel={props.accessibilityLabel}
    group={'completion:' + list().id} anchor={props.anchor ?? control()} placement="bottom-start" maxHeight={240}
    open={isOpen()} onClose={() => list().close?.()}>
    <OcAutocompleteList id={list().id} items={items()} activeKey={activeKey()} maxHeight={240}
      onActivate={setActive}
      onSelect={k => { props.onSelect?.(k); list().close?.(); }} />
  </OcOverlayMarker>;
}
