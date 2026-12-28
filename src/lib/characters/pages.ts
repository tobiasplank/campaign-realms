/**
 * What the character pages load before they are shown. A read that failed is
 * not "there is none": every loader here fails with it, and the page then
 * says that the sheet could not be loaded (`SheetUnread.astro`) instead of
 * calling it damaged, locked or gone. Null: there is no such character.
 */
import type { AstroGlobal } from 'astro';
import { CHARACTER_SECTIONS } from '../crypto/characterSections';
import { campaignRoleOf, toCampaignRole } from '../campaign/roles';
import type { StoredCheckpoint } from './checkpoints';
import { CharactersUnreadError, loadApprovals, loadCampaignCharacters, loadCheckpoints, loadOwnCharacters, loadWizardCampaign, noteUnread, orUnread, type ServerClient } from './server';
import type { ApprovalRecord, CharacterRecord } from './wire';

/** Runs a page's loads; null when something could not be read, which the page answers with 503 */
export async function pageRead<T>(Astro: Pick<AstroGlobal, 'response'>, load: () => Promise<T>): Promise<{ value: T } | null> {
  try {
    return { value: await load() };
  } catch (error) {
    if (!(error instanceof CharactersUnreadError)) throw error;
    Astro.response.status = 503;
    return null;
  }
}

/** ... for a part the page opens without, because it only names things or fills a choice; `Unread` says so */
export const partRead = <T>(load: () => Promise<T>): Promise<{ value: T } | null> => orUnread(load().then((value) => ({ value })));

/** The answer of a query that has to work */
async function read<T>(query: PromiseLike<{ data: T; error: { code?: string | null } | null }>): Promise<T> {
  const { data, error } = await query;
  noteUnread(error);
  return data;
}

const ownRecord = async (supabase: ServerClient, userId: string, publicId: string): Promise<CharacterRecord | null> =>
  (await loadOwnCharacters(supabase, userId, { sections: CHARACTER_SECTIONS, publicId }))[0] ?? null;

/** An own character with its campaign and approvals (/characters/<public_id>) */
export async function readOwnSheet(supabase: ServerClient, userId: string, publicId: string) {
  const record = await ownRecord(supabase, userId, publicId);
  if (!record) return null;
  const { campaignId } = record;
  if (!campaignId) return { record, campaign: null, approvals: [] as ApprovalRecord[], ownRole: null };
  const [campaign, approvals, member] = await Promise.all([
    read(supabase.from('campaigns').select('id, public_id, title, character_rules, module_settings, modules').eq('id', campaignId).maybeSingle()),
    loadApprovals(supabase, [record.id]),
    read(supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle()),
  ]);
  return { record, campaign, approvals: approvals.get(record.id) ?? [], ownRole: toCampaignRole(member?.role) };
}

/** An own character with the rules of its campaign (level up, editing) */
export async function readOwnCharacter(supabase: ServerClient, userId: string, publicId: string) {
  const record = await ownRecord(supabase, userId, publicId);
  if (!record) return null;
  const campaign = record.campaignId ? await read(supabase.from('campaigns').select('id, public_id, title, character_rules').eq('id', record.campaignId).maybeSingle()) : null;
  return { record, campaign };
}

/** ... for the edit wizard: a draft outside a campaign keeps the one it was started from (`?campaign=`) */
export async function readForEditing(supabase: ServerClient, userId: string, publicId: string, startedFrom: string | null) {
  const own = await readOwnCharacter(supabase, userId, publicId);
  return own && { ...own, startedFrom: own.record.campaignId ? null : await loadWizardCampaign(supabase, userId, startedFrom) };
}

/** ... with its checkpoints */
export async function readCheckpoints(supabase: ServerClient, userId: string, publicId: string) {
  const own = await readOwnCharacter(supabase, userId, publicId);
  if (!own) return null;
  const checkpoints: StoredCheckpoint[] = await loadCheckpoints(supabase, userId, own.record.id);
  return { ...own, checkpoints };
}

/** The campaign a character is aligned with before it joins; members only (RLS) */
export const readJoinedCampaign = (supabase: ServerClient, campaignPublicId: string) =>
  read(supabase.from('campaigns').select('id, public_id, title, character_rules').eq('public_id', campaignPublicId).maybeSingle());

/** A character as members of its campaign see it, with the campaign, its members and the reader's role */
export async function readCampaignSheet(supabase: ServerClient, userId: string, campaignPublicId: string, characterPublicId: string) {
  // RLS: only members see the campaign and its characters
  const campaign = await read(supabase.from('campaigns').select('*').eq('public_id', campaignPublicId).maybeSingle());
  if (!campaign) return null;
  const members = (await read(supabase.from('campaign_members').select('user_id, role').eq('campaign_id', campaign.id))) ?? [];
  const ownRow = members.find((member) => member.user_id === userId);
  const ownRole = ownRow ? campaignRoleOf(campaign.owner_id, userId, ownRow.role) : null;
  if (!ownRole) return null;
  const [record] = await loadCampaignCharacters(supabase, campaign.id, { publicId: characterPublicId });
  return record ? { record, campaign, members, ownRole } : null;
}

/** A character whose sheet a DM role checks, with the rules of the campaign and the role of its player */
export async function readTakeover(supabase: ServerClient, campaignId: string, characterPublicId: string) {
  const [[record], campaign] = await Promise.all([
    loadCampaignCharacters(supabase, campaignId, { publicId: characterPublicId }),
    read(supabase.from('campaigns').select('character_rules').eq('id', campaignId).maybeSingle()),
  ]);
  if (!record) return null;
  const owner = await read(supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', record.owner.id).maybeSingle());
  return { record, rules: campaign?.character_rules, ownerRole: toCampaignRole(owner?.role) };
}
