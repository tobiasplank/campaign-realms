/**
 * Which characters of a list wait for no approval, for the campaign's
 * dashboard: the server names every sheet without an approval of exactly its
 * revision, the browser takes out what is approved after all (a key rotation
 * makes a new revision of the same content) and what breaks no rule (plan
 * documentation/20261228_plan_edit_for_player_and_approvals.md, section 3).
 * Loaded only when the list isn't empty: it needs the rules engine.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { loadWizardSources } from '../srd/wizardSources';
import { approvalNeed, loadApprovalRules } from './approvalNeed';
import { contentForCharacter, loadCampaignContext } from './campaignContext';
import { fetchOwnCharacter, openOwnSection } from './client';
import { approvalTarget, openGrantedSection } from './sharing';
import type { CampaignCharacterRecord } from './wire';

/** A player's own sheet opens with their own key, also when the campaign doesn't see it */
async function openSheet(record: CampaignCharacterRecord, keys: CampaignKeys, identity: Identity) {
  if (record.owner.id !== identity.userId) return openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, keys);
  const own = await fetchOwnCharacter(record.id);
  return openOwnSection(record.id, 'sheet', own?.sections.sheet, identity);
}

/** Ids of the characters that wait for nobody; one that can't be judged is left out */
export async function settledCharacters(campaignId: string, records: readonly CampaignCharacterRecord[], keys: CampaignKeys, identity: Identity): Promise<Set<string>> {
  const settled = new Set<string>();
  if (records.length === 0) return settled;
  const [sources, context, approvals] = await Promise.all([loadWizardSources(), loadCampaignContext(campaignId, keys, identity), loadApprovalRules(campaignId, keys, identity)]);
  await Promise.all(
    records.map(async (record) => {
      try {
        const sheet = await openSheet(record, keys, identity);
        if (sheet.ok && (await approvalNeed(approvalTarget(record), sheet, contentForCharacter(sources, context, record.id), approvals)).settled) settled.add(record.id);
      } catch (err) {
        console.warn('[characters] Checking whether a sheet waits for approval failed:', err);
      }
    }),
  );
  return settled;
}
