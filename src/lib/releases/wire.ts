/** Window events of the "What's new" notes (phase 7) between the profile menu, the pages that list notes and the dialog; the notes themselves: dialogWire.ts */

/** The profile menu asks the dialog to show the newest notes */
export const WHATS_NEW_OPEN_EVENT = 'realm:whats-new';
/** The dialog stored the waiting notes as seen; the menu drops its marker */
export const WHATS_NEW_SEEN_EVENT = 'realm:whats-new-seen';

/** Marks the button that opens a note in the large view, with the note's id */
export const NOTE_OPEN_ATTRIBUTE = 'data-note-open';
