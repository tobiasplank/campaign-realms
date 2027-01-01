/**
 * What background runs in a DM's browser store (plan
 * documentation/20261225_plan_account_deletion.md, section 9). They sign as
 * the DM without anybody looking, so they never store what a former member
 * wrote and no DM has confirmed; it gets its new key once somebody did.
 *
 * Who may not read such a row any more loses it at once all the same: the
 * server takes it from them, its words and signature stay as they are.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { mayUse } from '../crypto/formerMembers';
import { saveCampaignContent, withholdContent, type ContentHandle, type SaveContentInput } from './client';
import { saveWithRetry } from './library';
import type { ContentKinds, KindIn } from './registry';

/** Whether anybody but DM roles reads the row now */
export const playersRead = ({ visibility, holders, withheld }: Pick<ContentHandle, 'visibility' | 'holders' | 'withheld'>): boolean =>
  visibility === 'party' ? !withheld : visibility === 'selected' && holders?.length !== 0;

/** Who reads a row once the run is through; 'hide': it names something its players must not see */
export type NextReaders = Pick<SaveContentInput<never>, 'visibility'> & { recipients?: readonly { userId: string }[] };

/** Players who lose the row; null: all of them, empty: nobody */
export function losing(row: Pick<ContentHandle, 'visibility' | 'holders' | 'withheld'>, next: NextReaders | 'hide'): readonly string[] | null {
  if (!playersRead(row)) return [];
  if (next === 'hide' || next.visibility === 'gm') return null;
  if (row.visibility === 'party') return next.visibility === 'party' ? [] : null;
  if (next.visibility === 'party' || !next.recipients) return [];
  const kept = new Set(next.recipients.map((recipient) => recipient.userId));
  return (row.holders ?? []).filter((id) => !kept.has(id));
}

type Row = ContentHandle | null | undefined;

/**
 * Whether a run leaves these rows alone, because nobody stands for one of
 * them. `row` is the one players read: whoever would lose it loses it now.
 */
export async function leavesAlone(parts: readonly Row[], row: Row, next: NextReaders | 'hide' | null): Promise<boolean> {
  if (parts.every((part) => !part || mayUse(part))) return false;
  const gone = row && next ? losing(row, next) : [];
  if (row && (gone === null || gone.length > 0)) await saveWithRetry(() => withholdContent(row.campaignId, row.id, gone ?? undefined));
  return true;
}

/**
 * Whether a run has anything to do with these rows: where nobody stands for
 * one of them only when players still read in `row` what they must not see.
 */
export const isDue = (parts: readonly Row[], row: Row, exposes: boolean): boolean => parts.every((part) => !part || mayUse(part)) || (exposes && !!row && playersRead(row));

/** `saveCampaignContent` for a run: null when the row was left alone */
export async function saveByRun<M extends ContentKinds>(kinds: M, input: SaveContentInput<KindIn<M>> & { previous: ContentHandle }, keys: CampaignKeys, identity: Identity): Promise<ContentHandle | null> {
  if (await leavesAlone([input.previous], input.previous, input)) return null;
  return saveWithRetry(() => saveCampaignContent(kinds, input, keys, identity));
}
