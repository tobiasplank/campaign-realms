/** Kinds of SRD entries whose pictures members see (picturePacks.ts), apart so that views load nothing else at first */
export const PICTURE_KINDS = ['item', 'spell', 'monster', 'feat', 'subclass', 'background', 'language'] as const;
export type PictureKind = (typeof PICTURE_KINDS)[number];
export const isPictureKind = (value: unknown): value is PictureKind => PICTURE_KINDS.some((kind) => kind === value);

/**
 * What packs hold: the pictures of a kind for lists; the few of all choices of
 * the character wizard together (`option`); those of monsters larger, for the views that show them at 96 px; and as landscapes for the cards of
 * fights (`wide`). All spells larger would be 2.9 MB, so spells have one size
 * between both
 */
export const PACK_KINDS = ['item', 'spell', 'monster', 'option', 'monster-large', 'wide'] as const;
export type PackKind = (typeof PACK_KINDS)[number];
/** The packs that hold the pictures of a kind for lists */
export const packKindOf = (kind: PictureKind): PackKind => (kind === 'item' || kind === 'spell' || kind === 'monster' ? kind : 'option');
/** The packs with the larger pictures of a kind; null without any */
export const largeOf = (kind: PackKind): PackKind | null => (kind === 'monster' ? 'monster-large' : null);
export const isPackKind = (value: unknown): value is PackKind => PACK_KINDS.some((kind) => kind === value);

/**
 * Default pictures (defaultPictures.ts) have a path like those admins gave an
 * entry, so entries, rules files and stored fights name both the same way; the
 * file part is always this one. A repainted picture keeps its path, so stored
 * fights show the new one.
 */
const DEFAULT_FILE = '00000000-0000-0000-0000-000000000000.webp';
export const defaultPicturePath = (kind: PictureKind, slug: string): string => `${kind}/${slug}/${DEFAULT_FILE}`;
export const isDefaultPicture = (path: string): boolean => path.endsWith(`/${DEFAULT_FILE}`);
