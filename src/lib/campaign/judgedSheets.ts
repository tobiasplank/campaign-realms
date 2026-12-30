/**
 * Sheets that wait for a DM role in campaigns where only broken rules need an
 * approval, on the page after signing in (redesign, plan
 * 20261230_plan_redesign_foundation.md, stage 3). The server names sheets
 * without an approval of their revision; this browser judges them as the
 * campaign's overview does, so both count the same. What one of them found
 * out counts for the whole tab (attention.ts).
 */
import { fetchCampaignRecords } from '../characters/client';
import { settledCharacters } from '../characters/settledSheets';
import { loadIdentityState } from '../crypto/identity';
import { rememberWaiting } from './attention';
import { ensureCampaignKeys } from './keys';
import type { OpenItem, UnjudgedSheets } from './openItems';
import { counted } from './openItems';

/** The item of one campaign, or none; null while the keys are locked */
export async function judgeSheets(userId: string, { campaignId, rules, sheets }: UnjudgedSheets): Promise<OpenItem[] | null> {
  const state = await loadIdentityState(userId);
  if (state.state !== 'unlocked') return null;
  const ids = new Set(sheets.map((sheet) => sheet.characterId));
  const [keys, records] = await Promise.all([ensureCampaignKeys(campaignId, state.identity), fetchCampaignRecords(campaignId)]);
  const settled = await settledCharacters(campaignId, records.filter((record) => ids.has(record.id)), keys, state.identity);
  const waiting = sheets.filter((sheet) => !settled.has(sheet.characterId));
  rememberWaiting(campaignId, rules, sheets, waiting.length);
  return counted('approval', waiting.map(({ at }) => ({ campaignId, at })));
}
