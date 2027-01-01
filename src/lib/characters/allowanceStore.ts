/**
 * Loading and saving what DM roles allow on sheets (allowances.ts). A row
 * that doesn't load or open is never read as "nothing allowed": the views
 * say that they don't know.
 */
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { fetchUnlockRecipients } from '../campaignContent/unlocks';
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { mayUse } from '../crypto/formerMembers';
import { keyTrust } from '../crypto/keyTrust';
import { withAllowance, type Allowance } from './allowances';
import { ALLOWANCE_CONTENT } from './kinds';

/** There is a row that can't be read: 'locked' while a key is missing, 'damaged' for good */
export type AllowancePoints = Allowance[] | 'locked' | 'damaged';

export class AllowanceError extends Error {
  constructor(readonly code: 'locked' | 'no-keys') {
    super(`Sheet allowance: ${code}`);
  }
}

interface Opened {
  points: AllowancePoints;
  handle: ContentHandle | null;
}

async function openAll(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, Opened>> {
  const rows = await fetchCampaignContent(campaignId, ['sheet_allowance']);
  return new Map(
    await Promise.all(
      rows.map(async (row): Promise<[string, Opened]> => {
        const opened = await openCampaignContent(ALLOWANCE_CONTENT, row, keys, identity);
        // A permission nobody stands for any more allows nothing: a DM gives it anew
        if (opened.ok && !mayUse(opened.handle)) return [row.id, { points: 'damaged', handle: null }];
        return [row.id, opened.ok ? { points: opened.value.payload.points, handle: opened.handle } : { points: opened.reason === 'no-key' ? 'locked' : 'damaged', handle: null }];
      }),
    ),
  );
}

/** By character; one without a row has nothing allowed */
export async function loadAllowances(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<(characterId: string) => AllowancePoints> {
  const rows = await openAll(campaignId, keys, identity);
  return (characterId) => {
    const row = rows.get(characterId);
    return row ? row.points : [];
  };
}

/**
 * Allows points of a sheet or takes that back, again on top of what another
 * DM role saved meanwhile (409). A damaged row can't be read by anyone any
 * more: it makes way for a new one.
 */
export async function changeAllowance(campaignId: string, character: { id: string; ownerId: string; ownerIsDm: boolean }, points: readonly { point: Allowance; on: boolean }[], keys: CampaignKeys, identity: Identity): Promise<Allowance[]> {
  for (let attempt = 0; ; attempt += 1) {
    const current = (await openAll(campaignId, keys, identity)).get(character.id);
    // This DM role has no key for it yet: others may read it, so it is never replaced
    if (current?.points === 'locked') throw new AllowanceError('locked');
    const stored = current && current.points !== 'damaged' ? current.points : [];
    const next = points.reduce<Allowance[]>((list, { point, on }) => withAllowance(list, point, on), stored);
    try {
      if (next.length === 0) {
        if (current) await deleteCampaignContent(campaignId, character.id);
        return next;
      }
      const response = await fetchUnlockRecipients(campaignId);
      const owner = keyTrust(identity.userId).screen(response.publicKeys).trusted.find((row) => row.userId === character.ownerId);
      // DM roles open it with their own key; anyone else would go on seeing the note
      if (!owner && !character.ownerIsDm) throw new AllowanceError('no-keys');
      const previous = current?.handle ?? undefined;
      if (current && !previous) await deleteCampaignContent(campaignId, character.id);
      await saveWithRetry(() =>
        saveCampaignContent(
          ALLOWANCE_CONTENT,
          {
            campaignId,
            kind: 'sheet_allowance',
            visibility: 'selected',
            payload: { v: 1, points: next },
            recipients: owner ? [{ userId: owner.userId, publicKeys: owner.publicKeys }] : [],
            ...(previous ? { previous } : { id: character.id }),
          },
          keys,
          identity,
        ),
      );
      return next;
    } catch (err) {
      if (attempt >= 3 || !(err instanceof ContentRequestError) || (err.status !== 409 && err.status !== 404)) throw err;
    }
  }
}
