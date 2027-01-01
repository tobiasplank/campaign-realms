/**
 * Says under a text that its author deleted their account, and who stands
 * for it now (plan documentation/20261225_plan_account_deletion.md, section
 * 9). Nothing for everything else, so any view can put it below what it
 * opened. The note itself loads only where there is one.
 */
import type { ReactNode } from 'react';
import { later } from '../../base/Later';
import type { FormerMark } from '../../../lib/crypto/formerMembers';

/** An opened row, as `ContentHandle` carries it */
export interface FormerRowMark {
  id: string;
  campaignId: string;
  former?: FormerMark;
  /** Something in it became hidden, so players no longer read it */
  withheld?: true;
  /** Values of an NPC: its own page goes on, a fight and a shared rest wait */
  npcValues?: boolean;
  /** Texts of an NPC: nothing waits for them, so nobody is asked to do anything */
  npcText?: boolean;
}

const FormerNoteText = later(() => import('./FormerNoteText'));

interface Props {
  /** Every row that has a say in what the view shows, from the area's own list (`questRows`, `documentRows`, ...): one that is missing could be confirmed nowhere */
  rows: readonly (FormerRowMark | null | undefined)[];
  isDm: boolean;
  /** Entries of the inventory that don't count: what they say, because no other place shows it */
  ledger?: ReactNode;
  className?: string;
  /** Instead of the live signal, where the view doesn't load its rows again with it */
  onVouched?: () => void;
  /** The NPC values that can't be right, each with the rule */
  doubts?: readonly string[];
}

export default function FormerNote({ rows, isDm, ledger, className, onVouched, doubts }: Props) {
  const marked = rows.flatMap((row) => (row?.former ? [{ ...row, former: row.former }] : []));
  // The row players read may be by somebody who is still here, while only its hidden part waits
  const withheld = rows.some((row) => row?.withheld);
  return marked.length > 0 ? <FormerNoteText rows={marked} withheld={withheld} isDm={isDm} ledger={ledger} className={className} onVouched={onVouched} doubts={doubts} /> : null;
}
