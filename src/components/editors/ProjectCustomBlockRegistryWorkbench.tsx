import { signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcEmpty } from '../base/OcEmpty';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';
import { selectCustomBlock } from './ProjectCustomBlockModel';
import type {
  CustomBlockCollection,
  CustomBlockRegistryDocument,
  CustomBlockSelection,
  ProjectCustomBlockIntent,
} from './ProjectCustomBlockModel';

export interface ProjectCustomBlockRegistryWorkbenchProps extends OcViewProps {
  document: CustomBlockRegistryDocument;
  error?: string;
  busy?: boolean;
  renderPreview?: (selection: CustomBlockSelection | null) => JSX.Element;
  renderInspector?: (selection: CustomBlockSelection | null) => JSX.Element;
  onAddCollection?: () => void;
  onConfigureCollection?: (key: string) => void;
  onRemoveCollection?: (key: string) => void;
  onAddBlock?: (collectionKey: string) => void;
  onRemoveBlock?: (collectionKey: string, blockKey: string) => void;
  onIntent?: (intent: ProjectCustomBlockIntent) => void;
}
export function ProjectCustomBlockRegistryWorkbench(
  props: ProjectCustomBlockRegistryWorkbenchProps) {
  const theme = useOcTheme();
  const collectionKey = signal('');
  const blockKey = signal('');
  const emit = (intent: ProjectCustomBlockIntent) => props.onIntent?.(intent);
  const selection = (): CustomBlockSelection | null =>
    selectCustomBlock(props.document, collectionKey() || undefined,
      blockKey() || undefined);
  const isSelected = (key: string, block?: string) => {
    const current = selection();
    return !!current && current.collectionKey === key
      && (block ? current.blockKey === block : !current.blockKey);
  };
  const rowStyle = (selected: boolean) => ({
    flexDirection: 'row' as const, alignItems: 'center' as const, gap: theme.number('space-xs'),
    paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-xs'),
    borderRadius: theme.number('radius-control'),
    backgroundColor: theme.color(selected ? 'bg-active' : 'bg-hover'),
  });
  const collectionRow = (collection: CustomBlockCollection) => (
    <View style={{ gap: theme.number('space-2xs') }}>
      <View
        role="button" focusable
        accessibilityLabel={collection.name}
        accessibilityState={{ selected: isSelected(collection.key) }}
        testID={'custom-block-collection-' + collection.key}
        onPress={() => { collectionKey.set(collection.key); blockKey.set(''); }}
        style={[rowStyle(isSelected(collection.key))]}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <OcText size="sm" bold>{collection.name}</OcText>
          <OcText size="xs" tone="muted">{collection.blocks.length + ' blocks'}</OcText>
        </View>
        <OcButton size="sm" variant="ghost" label="Add block"
          accessibilityLabel={'Add block to ' + collection.name}
          disabled={props.busy}
          onPress={() => { props.onAddBlock?.(collection.key);
            emit({ type: 'add-block', collectionKey: collection.key }); }} />
        <OcButton size="sm" variant="ghost" icon="mdiCogOutline" iconOnly
          accessibilityLabel={'Configure collection ' + collection.name}
          disabled={props.busy}
          onPress={() => { props.onConfigureCollection?.(collection.key);
            emit({ type: 'configure-collection', key: collection.key }); }} />
        <OcButton size="sm" variant="ghost" icon="mdiTrashCanOutline" iconOnly
          accessibilityLabel={'Remove collection ' + collection.name}
          disabled={props.busy}
          onPress={() => { props.onRemoveCollection?.(collection.key);
            emit({ type: 'remove-collection', key: collection.key }); }} />
      </View>
      <View style={{ paddingLeft: theme.number('space-md'), gap: theme.number('space-2xs') }}>
        {collection.blocks.map(entry => (
          <View
            role="button" focusable
            accessibilityLabel={entry.key}
            accessibilityState={{ selected: isSelected(collection.key, entry.key) }}
            testID={'custom-block-entry-' + entry.key}
            onPress={() => { collectionKey.set(collection.key); blockKey.set(entry.key); }}
            style={[rowStyle(isSelected(collection.key, entry.key))]}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <OcText size="sm">{entry.key}</OcText>
              <OcText size="xs" tone="muted">{entry.source}</OcText>
            </View>
            <OcButton size="sm" variant="ghost" icon="mdiTrashCanOutline" iconOnly
              accessibilityLabel={'Remove block ' + entry.key}
              disabled={props.busy}
              onPress={() => { props.onRemoveBlock?.(collection.key, entry.key);
                emit({ type: 'remove-block', collectionKey: collection.key,
                  blockKey: entry.key }); }} />
          </View>
        ))}
        {!collection.blocks.length ? (
          <OcText size="sm" tone="muted">No blocks in this collection</OcText>
        ) : null}
      </View>
    </View>
  );
  const current = () => selection();
  const collections = () => props.document.collections ?? [];
  return (
    <View testID={props.testID} style={[{ flex: 1, minHeight: 0, flexDirection: 'row',
      gap: theme.number('space-md'), padding: theme.number('space-md') }, props.style]}>
      <View style={{ width: 300, minWidth: 0, gap: theme.number('space-md'),
        borderWidth: hairline(), borderColor: theme.color('border-default'),
        borderRadius: theme.number('radius-surface'), padding: theme.number('space-sm') }}>
        <View style={{ flexDirection: 'row', gap: theme.number('space-xs'),
          alignItems: 'center' }}>
          <OcText size="sm" bold style={{ flex: 1 }}>Custom blocks</OcText>
          <OcButton size="sm" variant="soft" icon="mdiPlus" label="Add collection"
            disabled={props.busy}
            onPress={() => { props.onAddCollection?.(); emit({ type: 'add-collection' }); }} />
        </View>
        {props.error ? <OcText size="sm" tone="danger">{props.error}</OcText> : null}
        {collections().length ? collections().map(collectionRow) : (
          <OcEmpty icon="mdiToyBrickOutline" tone="muted" fill>No collections</OcEmpty>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: theme.number('space-md') }}>
        <View style={{ flex: 1, minHeight: 0 }}>
          {current()?.entry
            ? (props.renderPreview?.(current())
              ?? <OcEmpty icon="mdiToyBrickOutline" tone="muted" fill>Preview unavailable</OcEmpty>)
            : (
              <OcEmpty icon="mdiToyBrickOutline" tone="muted" fill>
                {current() ? 'No block selected' : 'Select a collection'}
              </OcEmpty>
            )}
        </View>
        {current()?.entry && props.renderInspector ? (
          <View>{props.renderInspector(current())}</View>
        ) : null}
      </View>
    </View>
  );
}
