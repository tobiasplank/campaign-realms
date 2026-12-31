/**
 * Whether the member is in the middle of something a dialog must not cut
 * into: text they type, another dialog, their turn in a fight, a purchase.
 * What wants their attention then shows a hint that waits
 * (src/components/play/AskedRolls.tsx).
 */
import { hasTypedText } from './unsavedText';

/** Anything that is filled in or chosen from; the field of a list is a button (SelectField.tsx) */
const FIELDS = 'input:not([type="checkbox"], [type="radio"], [type="button"]), textarea, select, [role="combobox"], [contenteditable="true"]';

/** Stands on a view as long as the member is at something there: `<section {...OCCUPIED}>` */
export const OCCUPIED = { 'data-occupied': '' } as const;

/** The focus stands in a field, also in one that opens a list */
export const isInField = (): boolean => document.activeElement?.matches(FIELDS) === true;

export const isOccupied = (): boolean => document.querySelector('dialog[open], [data-occupied]') !== null || isInField() || hasTypedText();
