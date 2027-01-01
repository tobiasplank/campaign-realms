/**
 * Who carries on the campaigns of somebody who deletes their account (plan
 * documentation/20261225_plan_account_deletion.md, section 8): what the
 * warning says about each of them, and what has to change first.
 */
import type { OwnCampaign } from './client';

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

/** How a campaign was before the first choice was settled, so it can be taken back when the account stays after all */
export interface HeirUndo {
  campaignId: string;
  deputyId: string | null;
  /** Became DM only for a choice made here */
  playerIds: string[];
}

export interface HeirActions {
  changeRole: (campaignId: string, userId: string, role: 'dm' | 'player', keepalive?: boolean) => Promise<unknown>;
  setDeputy: (campaignId: string, userId: string | null, keepalive?: boolean) => Promise<unknown>;
}

/**
 * Makes the chosen members Co-Owner; true when something changed. May stop
 * anywhere and start again with a list that is older or newer than what it
 * did: `undos` is written before each step. Who became DM for an earlier
 * choice plays again, but never the one who is chosen now.
 */
export async function settleHeirs(campaigns: readonly OwnCampaign[], heirs: Heirs, undos: HeirUndo[], { changeRole, setDeputy }: HeirActions): Promise<boolean> {
  let changed = false;
  for (const { campaignId, heirId, becomesDm } of heirChanges(campaigns, heirs)) {
    let undo = undos.find((entry) => entry.campaignId === campaignId);
    if (!undo) undos.push((undo = { campaignId, deputyId: campaigns.find((campaign) => campaign.id === campaignId)?.deputyId ?? null, playerIds: [] }));
    if (heirId && becomesDm) {
      if (!undo.playerIds.includes(heirId)) undo.playerIds.push(heirId);
      await changeRole(campaignId, heirId, 'dm');
    }
    await setDeputy(campaignId, heirId);
    changed = true;
  }
  for (const undo of undos) {
    const campaign = campaigns.find((entry) => entry.id === undo.campaignId);
    if (!campaign) continue;
    const outcome = outcomeOf(campaign, heirs);
    const heirId = outcome.kind === 'heir' ? outcome.heir.id : null;
    for (const playerId of undo.playerIds.filter((id) => id !== heirId)) {
      // Who left meanwhile has nothing to give back
      if (campaign.others.some((member) => member.id === playerId)) await changeRole(undo.campaignId, playerId, 'player');
      undo.playerIds = undo.playerIds.filter((id) => id !== playerId);
      changed = true;
    }
  }
  return changed;
}

/**
 * Nobody deletes anything now: whoever was chosen gives back what they got
 * for it. While the page unloads nothing comes after an answer, so all is
 * sent at once; the server comes to the same end in either order.
 */
export async function takeBack(undos: readonly HeirUndo[], { changeRole, setDeputy }: HeirActions, unloading = false): Promise<void> {
  const steps = undos.flatMap(({ campaignId, deputyId, playerIds }) => [
    () => setDeputy(campaignId, deputyId, unloading),
    ...playerIds.map((playerId) => () => changeRole(campaignId, playerId, 'player', unloading)),
  ]);
  if (unloading) await Promise.all(steps.map((step) => step()));
  else for (const step of steps) await step();
}

/** Who takes over each campaign, as the page shows it; the server compares it before it deletes anything */
export const heirsShown = (campaigns: readonly OwnCampaign[], heirs: Heirs): Record<string, string | null> =>
  Object.fromEntries(
    campaigns.map((campaign) => {
      const outcome = outcomeOf(campaign, heirs);
      return [campaign.id, outcome.kind === 'heir' ? outcome.heir.id : null];
    }),
  );

/** Campaigns whose Co-Owner can't open the secret notes yet */
export const missingKeys = (campaigns: readonly OwnCampaign[], heirs: Heirs): string[] =>
  campaigns.flatMap((campaign) => {
    const outcome = outcomeOf(campaign, heirs);
    return outcome.kind === 'heir' && outcome.missing ? [campaign.id] : [];
  });
