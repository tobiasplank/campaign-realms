/**
 * Campaign dashboard (plan documentation/20261211_plan_campaign_dashboard_modules.md,
 * section 2): grouping of log entries for "since your last visit" and the
 * place every row leads to. Pure functions; the island loads the data.
 */
import { campaignPath } from './invites';
import { campaignCharacterPath, characterPath } from '../characters/paths';
import { severityRank, type LogCategory, type LogEntry, type LogSeverity } from './logs';
import type { CampaignAttention } from './players';
import { codexPath } from '../wiki/titles';
import { encountersPath } from '../encounters/titles';

/** Entries of one subject and category, newest first */
export interface LogGroup {
  key: string;
  category: LogCategory;
  characterId: string | null;
  /** Member the entries are about when no character is involved */
  userId: string | null;
  /** Wiki entry of the newest entry, if any */
  contentId: string | null;
  entries: LogEntry[];
  latest: string;
  severity: LogSeverity;
}

/**
 * Bundles entries by subject (character, else member) and category, so
 * "Borin: 3 sheet changes" takes one row. Groups are ordered newest first.
 */
export function groupLogEntries(entries: readonly LogEntry[]): LogGroup[] {
  const groups = new Map<string, LogGroup>();
  const sorted = [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const entry of sorted) {
    const subject = entry.characterId ?? entry.subjectUserId ?? entry.actorId ?? 'none';
    const key = `${entry.category}:${subject}`;
    const group = groups.get(key);
    if (group) {
      group.entries.push(entry);
      if (severityRank(entry.severity) > severityRank(group.severity)) group.severity = entry.severity;
      continue;
    }
    groups.set(key, {
      key,
      category: entry.category,
      characterId: entry.characterId,
      userId: entry.characterId ? null : (entry.subjectUserId ?? entry.actorId),
      contentId: entry.contentId,
      entries: [entry],
      latest: entry.createdAt,
      severity: entry.severity,
    });
  }
  return [...groups.values()];
}

export interface TargetContext {
  campaignPublicId: string;
  isDm: boolean;
  /** Public ids of the campaign's characters by id */
  characterPublicIds: ReadonlyMap<string, string>;
  /** Ids of the caller's own characters */
  ownCharacterIds: ReadonlySet<string>;
  /** Codex module on */
  codex?: boolean;
  /** Encounters module on */
  encounters?: boolean;
}

export const campaignLogsPath = (campaignPublicId: string): string => `${campaignPath(campaignPublicId)}/logs`;
export const campaignPlayersPath = (campaignPublicId: string): string => `${campaignPath(campaignPublicId)}/players`;
/** Element id of a party on the players page, for links from elsewhere */
/** An NPC's page, by the character's public id */
export const npcPath = (campaignPublicId: string, characterPublicId: string): string => `${campaignPlayersPath(campaignPublicId)}/npcs/${characterPublicId}`;
export const partyAnchor = (partyId: string): string => `party-${partyId}`;
export const characterReviewPath = (campaignPublicId: string, characterPublicId: string): string =>
  `${campaignPlayersPath(campaignPublicId)}/${characterPublicId}/review`;

/**
 * Where a group leads: the character (own sheet, or the campaign view of
 * someone else's, where DM roles approve it), the takeover for proposals, player management for
 * party changes, else the log filtered to the member.
 */
export function logGroupTarget(group: LogGroup, ctx: TargetContext): string {
  const publicId = group.characterId ? ctx.characterPublicIds.get(group.characterId) : undefined;
  if (group.characterId && publicId) {
    if (ctx.ownCharacterIds.has(group.characterId)) return characterPath(publicId);
    // Proposals continue in the takeover; everything else opens the campaign view with the approval
    if (ctx.isDm && group.category === 'proposal') return characterReviewPath(ctx.campaignPublicId, publicId);
    return campaignCharacterPath(ctx.campaignPublicId, publicId);
  }
  if (group.category === 'party' && ctx.isDm) return campaignPlayersPath(ctx.campaignPublicId);
  // One wiki entry leads to it, several to the codex
  if (group.category === 'wiki' && ctx.codex) {
    const single = group.entries.every((entry) => entry.contentId !== null && entry.contentId === group.contentId);
    return codexPath(ctx.campaignPublicId, single ? group.contentId : null);
  }
  if (group.category === 'encounter' && ctx.encounters) return encountersPath(ctx.campaignPublicId);
  const logs = campaignLogsPath(ctx.campaignPublicId);
  return ctx.isDm && group.userId ? `${logs}?player=${group.userId}` : logs;
}

/** Number of open items, as the zone heading shows it */
export function attentionCount(attention: CampaignAttention, advancementRequests = 0): number {
  return attention.partyRequests.length + attention.itemRequests.length + attention.unapproved.length + attention.proposals.length + advancementRequests;
}
