/**
 * Browser side of the "What's new" notes (phase 7): the wire parser of
 * /api/user/releases and the window events between the profile menu and the
 * dialog.
 */
import { isArtId, type ArtId } from '../art';
import { arr, looseObject, narrowed, nullable, obj, str } from '../api/wire';
import { parseVersion } from '../versions/version';
import { RELEASE_AREAS, type ReleaseArea } from './areas';

/** The profile menu asks the dialog to show the newest notes */
export const WHATS_NEW_OPEN_EVENT = 'realm:whats-new';
/** The dialog stored the waiting notes as seen; the menu drops its marker */
export const WHATS_NEW_SEEN_EVENT = 'realm:whats-new-seen';

/** Marks the button that opens a note in the large view, with the note's id */
export const NOTE_OPEN_ATTRIBUTE = 'data-note-open';

const artId = narrowed((value): ArtId | null => (isArtId(value) ? value : null));

const area = narrowed((value): ReleaseArea | null => RELEASE_AREAS.find((entry) => entry === value) ?? null);
const version = narrowed((value): string | null => (typeof value === 'string' && parseVersion(value) ? value : null));

const slide = obj({ noteId: str, area, version: nullable(version), title: str, points: arr(str) }, { body: str, details: str, art: artId, image: str, alt: str });

export const releaseDialogWire = looseObject({
  slides: arr(slide),
  more: arr(slide),
  unseen: arr(str),
});
