/**
 * The picture of an SRD entry, from a platform admin (`srd_overrides.image`)
 * or the default one (defaultPictures.ts), as the rules files carry it (rulesFiles.ts). Parsed where it is shown, so one
 * broken picture never costs a page its rules data.
 */
import { parseSrdImage, type SrdImage } from './overrides';

export const entryImage = (entry: { image?: unknown } | null | undefined): SrdImage | null => (entry?.image === undefined ? null : parseSrdImage(entry.image));
