/**
 * Texts of members who deleted their account and for which no DM stands (plan
 * 20261225_plan_account_deletion.md, section 9): the assistant reads them and
 * says so, but never saves on top of them. Saving signs the whole text in the
 * member's name, and that a DM decides in the app after reading it. The store
 * itself refuses as well (`refuseUnconfirmed`, called by `installRuntime`).
 */
import type { ContentHandle } from '../../src/lib/campaignContent/client';
import { mayUse } from '../../src/lib/crypto/formerMembers';

type Row = Pick<ContentHandle, 'former'> | null | undefined;

const confirmed = (rows: readonly Row[]): boolean => rows.every((row) => !row || mayUse(row));

const STEP = 'A DM can read it in the app and choose "Confirm entry" there.';

/** Behind an entry of a list */
export const originTag = (...rows: Row[]): string => (confirmed(rows) ? '' : ' (not confirmed: read only)');

/** Below a text */
export const originHint = (...rows: Row[]): string => (confirmed(rows) ? '' : `\n\nNot confirmed: a former member wrote this, and its origin can no longer be checked. Tell the user when you use it. It can't be changed until it is confirmed. ${STEP}`);

export function requireConfirmed(...rows: Row[]): void {
  if (!confirmed(rows)) throw new Error(`Nothing was written: a former member wrote this, and no DM has confirmed it yet. Saving would vouch for the whole text in the user's name. ${STEP} Then try again.`);
}
