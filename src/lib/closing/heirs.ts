/**
 * Who carries on the campaigns of somebody who deletes their account (plan
 * documentation/20261225_plan_account_deletion.md, section 8): what the
 * warning says about each of them, and what has to change first.
 */
import type { OwnCampaign } from './client';

type Member = OwnCampaign['others'][number];

/** Chosen Co-Owner by campaign; null: nobody. Campaigns without an entry keep theirs. */
export type Heirs = Readonly<Record<string, string | null>>;

/** DMs first; guests can't become Co-Owner */
export const candidatesOf = (campaign: OwnCampaign): Member[] => [...campaign.others.filter((member) => member.role === 'dm'), ...campaign.others.filter((member) => member.role === 'player')];

export type Outcome =
  /** Nobody else is in it: it goes with the account */
  | { kind: 'alone' }
  /** 14 days for somebody to take it over */
  | { kind: 'nobody' }
  /** `missing`: a DM who can't open the secret notes yet */
  | { kind: 'heir'; heir: Member; becomesDm: boolean; missing: boolean };

export function outcomeOf(campaign: OwnCampaign, heirs: Heirs): Outcome {
  if (campaign.others.length === 0) return { kind: 'alone' };
  const chosen = campaign.id in heirs ? heirs[campaign.id] : campaign.deputyId;
  const heir = candidatesOf(campaign).find((member) => member.id === chosen);
  if (!heir) return { kind: 'nobody' };
  const becomesDm = heir.role !== 'dm';
  return { kind: 'heir', heir, becomesDm, missing: !becomesDm && !heir.readsSecrets };
}

/** Campaigns whose Co-Owner has to change, and who becomes a DM for it */
export function heirChanges(campaigns: readonly OwnCampaign[], heirs: Heirs): { campaignId: string; heirId: string | null; becomesDm: boolean }[] {
  return campaigns.flatMap((campaign) => {
    const outcome = outcomeOf(campaign, heirs);
    if (outcome.kind === 'alone') return [];
    const heirId = outcome.kind === 'heir' ? outcome.heir.id : null;
    return heirId === campaign.deputyId ? [] : [{ campaignId: campaign.id, heirId, becomesDm: outcome.kind === 'heir' && outcome.becomesDm }];
  });
}

/** What `heirChanges` changed, so it can be taken back when the account stays after all */
export interface HeirUndo {
  campaignId: string;
  deputyId: string | null;
  /** Was no DM before */
  playerId: string | null;
}

export const undoOf = (campaigns: readonly OwnCampaign[], change: ReturnType<typeof heirChanges>[number]): HeirUndo => ({
  campaignId: change.campaignId,
  deputyId: campaigns.find((campaign) => campaign.id === change.campaignId)?.deputyId ?? null,
  playerId: change.becomesDm ? change.heirId : null,
});

/** Campaigns whose Co-Owner can't open the secret notes yet */
export const missingKeys = (campaigns: readonly OwnCampaign[], heirs: Heirs): string[] =>
  campaigns.flatMap((campaign) => {
    const outcome = outcomeOf(campaign, heirs);
    return outcome.kind === 'heir' && outcome.missing ? [campaign.id] : [];
  });
