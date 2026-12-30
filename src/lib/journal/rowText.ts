/**
 * The text of an entry as rows of the journal show it (redesign, plan
 * 20261230_plan_redesign_foundation.md): secret passages as this reader may
 * read them, the others by their hint, never the bare mark.
 */
import type { JournalEntryPayload } from './entry';
import { passagesOf, resolveVeils, type OpenFragment } from '../textFragments';

export const rowText = (payload: Pick<JournalEntryPayload, 'text' | 'veils'>, fragments: readonly OpenFragment[] | undefined, veilLabel: string): string => resolveVeils(payload.text, passagesOf(fragments), payload.veils, veilLabel);
