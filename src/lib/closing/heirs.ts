/**
 * Who carries on the campaigns of somebody who deletes their account (plan
 * documentation/20261225_plan_account_deletion.md, section 8): what the
 * warning says about each of them, and what the server is told. Nothing in a
 * campaign changes before the account is deleted.
 */
import type { HeirKey, HeirsShown, OwnCampaign } from './client';

type Member = OwnCampaign['others'][number];

/** Chosen Co-Owner by campaign; null: nobody. Campaigns without an entry keep theirs. */
export type Heirs = Readonly<Record<string, string | null>>;

/** DMs first; guests can't become Co-Owner, nor who can't carry a campaign */
export const candidatesOf = (campaign: OwnCampaign): Member[] => (['dm', 'player'] as const).flatMap((role) => campaign.others.filter((member) => member.role === role && member.mayOwn));

export type Outcome =
  /** Nobody else is in it: it goes with the account */
  | { kind: 'alone' }
  /** 14 days for somebody to take it over */
  | { kind: 'nobody' }
  /** `missing`: can't open the secret notes yet, so the key goes along */
  | { kind: 'heir'; heir: Member; becomesDm: boolean; missing: boolean };

export function outcomeOf(campaign: OwnCampaign, heirs: Heirs): Outcome {
  if (campaign.others.length === 0) return { kind: 'alone' };
  const chosen = campaign.id in heirs ? heirs[campaign.id] : campaign.deputyId;
  const heir = candidatesOf(campaign).find((member) => member.id === chosen);
  if (!heir) return { kind: 'nobody' };
  return { kind: 'heir', heir, becomesDm: heir.role !== 'dm', missing: !heir.readsSecrets };
}

/** The keys this browser wrapped for heirs, by campaign and member */
export type HeirKeys = ReadonlyMap<string, HeirKey>;
export const heirKeyId = (campaignId: string, heirId: string): string => `${campaignId}|${heirId}`;

/** Who takes over each campaign, as the page shows it; the server compares it before it notes anything */
export const heirsShown = (campaigns: readonly OwnCampaign[], heirs: Heirs, keys: HeirKeys): HeirsShown =>
  Object.fromEntries(
    campaigns.map((campaign) => {
      const outcome = outcomeOf(campaign, heirs);
      return [campaign.id, outcome.kind === 'heir' ? { id: outcome.heir.id, key: (outcome.missing && keys.get(heirKeyId(campaign.id, outcome.heir.id))) || null } : null];
    }),
  );

/** Heirs who can't open the secret notes, and no key for them goes along yet */
export const missingKeys = (campaigns: readonly OwnCampaign[], heirs: Heirs, keys: HeirKeys): { campaign: OwnCampaign; heir: Member }[] =>
  campaigns.flatMap((campaign) => {
    const outcome = outcomeOf(campaign, heirs);
    return outcome.kind === 'heir' && outcome.missing && !keys.has(heirKeyId(campaign.id, outcome.heir.id)) ? [{ campaign, heir: outcome.heir }] : [];
  });

/**
 * Nobody could open the secret notes once the account is gone: nobody takes
 * over, or the heir lacks the key and none goes along, and no other DM holds
 * it, whose browser would hand it on.
 */
export function secretsLost(campaign: OwnCampaign, heirs: Heirs, keys: HeirKeys): boolean {
  const outcome = outcomeOf(campaign, heirs);
  if (campaign.dmKeyVersion === 0 || outcome.kind === 'alone') return false;
  if (outcome.kind === 'heir' && (!outcome.missing || keys.has(heirKeyId(campaign.id, outcome.heir.id)))) return false;
  return !campaign.others.some((member) => member.role === 'dm' && member.mayOwn && member.readsSecrets);
}
