/**
 * Session readiness (plan documentation/20261215_plan_session_one_feedback.md,
 * phase S7): per player whether a character is in the campaign, complete,
 * approved and playable, and whether the player is online. Computed in the
 * browser from what the reader already loads (character records, the open
 * approvals of the dashboard, the presence heartbeat); every issue maps to a
 * fix text in `campaignDashboard.readiness.fix`.
 */
import type { CampaignRole } from '../../types/database.types';

/** Character issues, in the order a player would fix them */
export const CHARACTER_ISSUES = ['draft', 'handover', 'approval', 'play-state'] as const;
export type CharacterIssue = (typeof CHARACTER_ISSUES)[number];

/** Whoever has a page of the campaign open was seen at the moment of the answer; the margin covers a stream that is just coming back */
export const ONLINE_WINDOW_MS = 90 * 1000;

interface PresenceInput {
  members: readonly string[];
  /** The heartbeats of campaign pages in front */
  visits: readonly { userId: string; seenAt: string }[];
  /** When each account had any page of the campaign open last, sheets and tabs in the background included (`lastOn`) */
  pages: ReadonlyMap<string, number>;
  /** Who asks is there now: their time is the clock for all others */
  reader: string;
  now: number;
}

/** When each member was seen last, as the server tells the DM roles */
export function presenceOf({ members, visits, pages, reader, now }: PresenceInput): { userId: string; seenAt: string }[] {
  const visited = new Map(visits.map((visit) => [visit.userId, Date.parse(visit.seenAt)]));
  return [...new Set(members)].flatMap((userId) => {
    const at = userId === reader ? now : Math.max(visited.get(userId) || 0, pages.get(userId) ?? 0);
    return at > 0 ? [{ userId, seenAt: new Date(at).toISOString() }] : [];
  });
}

export interface ReadinessMember {
  id: string;
  role: CampaignRole;
}

export interface ReadinessRecord {
  id: string;
  status: 'draft' | 'complete';
  owner: { id: string };
  reserve?: true;
  handoverPending?: true;
  /** Sections the reader can open; DM roles see `state` only once the owner shared it */
  sections: { state?: unknown };
}

export interface ReadinessInput {
  members: readonly ReadinessMember[];
  records: readonly ReadinessRecord[];
  /** Characters whose current sheet has no approval */
  unapproved: ReadonlySet<string>;
  /** DM roles: when each member was seen last; null for players (they read only their own row) */
  presence: ReadonlyMap<string, string> | null;
  /** Whether the reader sees other members' shared sections (DM roles) */
  dmView: boolean;
}

export interface CharacterReadiness {
  id: string;
  issues: CharacterIssue[];
}

export interface PlayerReadiness {
  userId: string;
  /** The character to show: a ready one first, otherwise the one with the fewest issues */
  character: CharacterReadiness | null;
  /** null when unknown (players' own line) */
  online: boolean | null;
  /** Last heartbeat, when known */
  lastSeen: string | null;
  ready: boolean;
}

/** Issues of one character in the reader's view */
export function characterIssues(record: ReadinessRecord, unapproved: ReadonlySet<string>, dmView: boolean): CharacterIssue[] {
  if (record.status !== 'complete') return ['draft'];
  const issues: CharacterIssue[] = [];
  if (record.handoverPending) issues.push('handover');
  if (unapproved.has(record.id)) issues.push('approval');
  // The owner's sheet shares the play state with the DM key on its first open
  if (dmView && record.sections.state === undefined) issues.push('play-state');
  return issues;
}

export function isOnline(seenAt: string | undefined, now: number): boolean {
  if (!seenAt) return false;
  const at = Date.parse(seenAt);
  return Number.isFinite(at) && now - at <= ONLINE_WINDOW_MS;
}

/** One line per player, and per DM role with a finished character of their own in play (others need none), in member order; guests only watch */
export function sessionReadiness(input: ReadinessInput): PlayerReadiness[] {
  // The reader is seen right now: the latest time is the server's clock at the moment of the answer, whatever this device's says and however old the answer is
  const now = Math.max(0, ...[...(input.presence?.values() ?? [])].map((at) => Date.parse(at) || 0));
  return input.members
    .filter((member) => member.role === 'player' || (member.role !== 'guest' && input.records.some((record) => record.owner.id === member.id && !record.reserve && record.status === 'complete')))
    .map((member) => {
      const characters = input.records
        .filter((record) => record.owner.id === member.id && !record.reserve)
        .map((record) => ({ id: record.id, issues: characterIssues(record, input.unapproved, input.dmView) }));
      const character = characters.reduce<CharacterReadiness | null>((best, item) => (!best || item.issues.length < best.issues.length ? item : best), null);
      const lastSeen = input.presence?.get(member.id) ?? null;
      const online = input.presence ? isOnline(lastSeen ?? undefined, now) : null;
      return { userId: member.id, character, online, lastSeen, ready: character !== null && character.issues.length === 0 && online !== false };
    });
}
