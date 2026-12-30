/**
 * The wire parser of /api/user/releases, for the "What's new" dialog. It knows
 * the areas and paintings of the notes, so WhatsNew.tsx, which stands on every
 * page, loads it only when notes are asked for.
 */
import { isArtId, type ArtId } from '../art';
import { arr, looseObject, narrowed, nullable, obj, str } from '../api/wire';
import { parseVersion } from '../versions/version';
import { RELEASE_AREAS, type ReleaseArea } from './areas';

const artId = narrowed((value): ArtId | null => (isArtId(value) ? value : null));

const area = narrowed((value): ReleaseArea | null => RELEASE_AREAS.find((entry) => entry === value) ?? null);
const version = narrowed((value): string | null => (typeof value === 'string' && parseVersion(value) ? value : null));

const slide = obj({ noteId: str, area, version: nullable(version), title: str, points: arr(str) }, { body: str, details: str, art: artId, image: str, alt: str });

export const releaseDialogWire = looseObject({
  slides: arr(slide),
  more: arr(slide),
  unseen: arr(str),
});
