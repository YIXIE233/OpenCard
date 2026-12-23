// Read-only projections, pure helpers and structured intents for the custom
// block registry (.opencard/blocks/blocks.json). Hosts own disk access and
// .ocblock parsing; nothing here touches the DOM or a document store.

export const CUSTOM_BLOCK_KEY_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
const BLOCK_SOURCE_PATTERN = /\.ocblock$/i;
export interface CustomBlockRegistryEntry { key: string; source: string }
export interface CustomBlockCollection {
  key: string;
  name: string;
  blocks: readonly CustomBlockRegistryEntry[];
}
export interface CustomBlockRegistryDocument {
  collections?: readonly CustomBlockCollection[];
}
export interface CustomBlockSelection {
  collectionKey: string;
  blockKey?: string;
  entry?: CustomBlockRegistryEntry;
  collection?: CustomBlockCollection;
}
export interface CustomBlockCollectionSettingsRequest {
  name: string;
  key: string;
  sources: readonly string[];
  originalKey?: string;
}
export type ProjectCustomBlockIntent =
  | { type: 'add-collection' }
  | { type: 'configure-collection'; key: string }
  | { type: 'remove-collection'; key: string }
  | { type: 'add-block'; collectionKey: string }
  | { type: 'remove-block'; collectionKey: string; blockKey: string }
  | { type: 'submit-collection-settings'; request: CustomBlockCollectionSettingsRequest }
  | { type: 'save-repair'; rawText: string };

export function slugifyCustomBlockKey(name: string): string {
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-');
  return slug && /^[a-z0-9]/.test(slug) ? slug : '';
}
export function createAvailableCustomBlockKey(name: string,
  taken: readonly string[], fallback: string): string {
  const used = new Set(taken.map(key => key.toLowerCase()));
  const base = slugifyCustomBlockKey(name) || fallback;
  if (!used.has(base)) return base;
  for (let index = 2; index < 10000; index += 1) {
    const candidate = base + '-' + index;
    if (!used.has(candidate)) return candidate;
  }
  return base;
}
export function isValidBlockSource(source: string): boolean {
  return BLOCK_SOURCE_PATTERN.test(source.trim());
}
export function blockKeyFromSource(source: string): string {
  const file = source.replace(/\\/g, '/').split('/').pop() ?? source;
  return slugifyCustomBlockKey(file.replace(/\.ocblock$/i, ''));
}
export function validateCollectionSettings(draft: { name: string; key: string },
  existingKeys: readonly string[], originalKey?: string): string {
  if (!draft.name.trim()) return 'Name is required';
  if (!CUSTOM_BLOCK_KEY_PATTERN.test(draft.key.trim())) return 'Invalid key';
  const wanted = draft.key.trim().toLowerCase();
  const original = originalKey?.toLowerCase();
  const duplicate = existingKeys.some(key => key.toLowerCase() === wanted
    && key.toLowerCase() !== original);
  return duplicate ? 'Key already exists' : '';
}
export function findCollectionIssues(document: CustomBlockRegistryDocument):
  { kind: 'duplicate-collection-key' | 'duplicate-key'; locationText: string;
    description: string }[] {
  const issues: { kind: 'duplicate-collection-key' | 'duplicate-key';
    locationText: string; description: string }[] = [];
  const seenCollections = new Set<string>();
  for (const collection of document.collections ?? []) {
    const identity = collection.key.toLowerCase();
    if (seenCollections.has(identity)) {
      issues.push({ kind: 'duplicate-collection-key', locationText: collection.name,
        description: 'Duplicate collection key: ' + collection.key });
    } else seenCollections.add(identity);
    const seenBlocks = new Set<string>();
    for (const entry of collection.blocks) {
      const blockIdentity = entry.key.toLowerCase();
      if (seenBlocks.has(blockIdentity)) {
        issues.push({ kind: 'duplicate-key', locationText: entry.key,
          description: 'Duplicate block key: ' + entry.key });
      } else seenBlocks.add(blockIdentity);
    }
  }
  return issues;
}
export function selectCustomBlock(document: CustomBlockRegistryDocument,
  collectionKey?: string, blockKey?: string): CustomBlockSelection | null {
  const collections = document.collections ?? [];
  const collection = collections.find(item => item.key === collectionKey)
    ?? collections[0];
  if (!collection) return null;
  const entry = collection.blocks.find(item => item.key === blockKey)
    ?? collection.blocks[0];
  return { collectionKey: collection.key, blockKey: entry?.key,
    entry, collection };
}
export function upsertCollection(document: CustomBlockRegistryDocument,
  request: CustomBlockCollectionSettingsRequest): CustomBlockRegistryDocument {
  const collections = [...(document.collections ?? [])];
  const index = request.originalKey
    ? collections.findIndex(item => item.key === request.originalKey) : -1;
  const existingBlocks = index >= 0 ? collections[index].blocks : [];
  const taken = new Set(existingBlocks.map(block => block.key.toLowerCase()));
  const added: CustomBlockRegistryEntry[] = [];
  for (const source of request.sources) {
    const key = blockKeyFromSource(source);
    if (!key || !CUSTOM_BLOCK_KEY_PATTERN.test(key) || taken.has(key)) continue;
    taken.add(key);
    added.push({ key, source: source.replace(/\\/g, '/') });
  }
  const next: CustomBlockCollection = {
    key: request.key.trim(), name: request.name.trim(),
    blocks: index >= 0 ? [...existingBlocks, ...added] : added,
  };
  if (index >= 0) collections[index] = next; else collections.push(next);
  return { collections };
}
export function removeCollection(document: CustomBlockRegistryDocument,
  key: string): CustomBlockRegistryDocument {
  return { collections: (document.collections ?? [])
    .filter(collection => collection.key !== key) };
}
export function removeBlock(document: CustomBlockRegistryDocument,
  collectionKey: string, blockKey: string): CustomBlockRegistryDocument {
  return { collections: (document.collections ?? []).map(collection =>
    collection.key === collectionKey
      ? { ...collection, blocks: collection.blocks.filter(b => b.key !== blockKey) }
      : collection) };
}
