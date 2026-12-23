/**
 * Browser side of the "What's new" notes (phase 7): the wire parser of
 * /api/user/releases and the window events between the profile menu and the
 * dialog.
 */
import { isArtId, type ArtId } from '../art';
import { arr, looseObject, narrowed, obj, str } from '../api/wire';

/** The profile menu asks the dialog to show the newest notes */
export const WHATS_NEW_OPEN_EVENT = 'realm:whats-new';
/** The dialog stored the waiting notes as seen; the menu drops its marker */
export const WHATS_NEW_SEEN_EVENT = 'realm:whats-new-seen';

/** Marks the button that opens a note in the large view, with the note's id */
export const NOTE_OPEN_ATTRIBUTE = 'data-note-open';

const artId = narrowed((value): ArtId | null => (isArtId(value) ? value : null));

export const releaseDialogWire = looseObject({
  slides: arr(obj({ noteId: str, title: str, points: arr(str) }, { body: str, art: artId, image: str, alt: str })),
  more: arr(str),
  unseen: arr(str),
});
