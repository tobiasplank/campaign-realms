/** Kinds of SRD entries whose pictures members see (picturePacks.ts), apart so that views load nothing else at first */
export const PICTURE_KINDS = ['item', 'spell', 'monster'] as const;
export type PictureKind = (typeof PICTURE_KINDS)[number];
export const isPictureKind = (value: unknown): value is PictureKind => PICTURE_KINDS.some((kind) => kind === value);
