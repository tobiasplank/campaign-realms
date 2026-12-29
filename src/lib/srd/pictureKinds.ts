/** Kinds of SRD entries whose pictures members see (picturePacks.ts), apart so that views load nothing else at first */
export const PICTURE_KINDS = ['item', 'spell', 'monster', 'feat', 'subclass', 'background', 'language'] as const;
export type PictureKind = (typeof PICTURE_KINDS)[number];
export const isPictureKind = (value: unknown): value is PictureKind => PICTURE_KINDS.some((kind) => kind === value);

/**
 * What packs hold: the pictures of a kind for lists; the few of all choices of
 * the character wizard together (`option`); monsters as landscapes for the
 * cards of fights (`wide`); our painted portraits, classes and creature types
 * (`art`, src/lib/art); the paintings of how a fight ended (`end`), which load
 * on the pages of fights whatever happens; the one of a death (`death`),
 * which every sheet loads: with the endings it would load six times as much;
 * and the surroundings of pursuits (`place`), which only a pursuit loads.
 * `wide` and `end` also exist larger for desktops: a page loads one size or
 * the other, chosen by its window alone (`sizedKind`)
 */
export const PACK_KINDS = ['item', 'spell', 'monster', 'option', 'wide', 'art', 'end', 'death', 'place', 'wide-large', 'end-large'] as const;
export type PackKind = (typeof PACK_KINDS)[number];
/** Packs with pictures of entries, which admins may replace */
export type EntryPackKind = Exclude<PackKind, 'art' | 'end' | 'death' | 'place' | 'end-large'>;
/** What views ask for; which size comes is not theirs to say */
export type ViewPackKind = Exclude<PackKind, 'wide-large' | 'end-large'>;
/** The packs a page loads for a kind: windows as wide as a desktop show some pictures larger than phones ever do */
export const sizedKind = (kind: ViewPackKind, desktop: boolean): PackKind => (desktop && (kind === 'wide' || kind === 'end') ? `${kind}-large` : kind);
/** The packs that hold the pictures of a kind for lists */
export const packKindOf = (kind: PictureKind): EntryPackKind => (kind === 'item' || kind === 'spell' || kind === 'monster' ? kind : 'option');
export const isPackKind = (value: unknown): value is PackKind => PACK_KINDS.some((kind) => kind === value);

/**
 * Default pictures (defaultPictures.ts) have a path like those admins gave an
 * entry, so entries, rules files and stored fights name both the same way; the
 * file part is always this one. A repainted picture keeps its path, so stored
 * fights show the new one.
 */
const DEFAULT_FILE = '00000000-0000-0000-0000-000000000000.webp';
export const defaultPicturePath = (kind: PictureKind, slug: string): string => `${kind}/${slug}/${DEFAULT_FILE}`;
/** A painting of ours (`ArtId`) in the packs of the kinds `art`, `end`, `death` and `place` */
export const artPicturePath = (id: string): string => `art/${id}/${DEFAULT_FILE}`;
export const isDefaultPicture = (path: string): boolean => path.endsWith(`/${DEFAULT_FILE}`);
