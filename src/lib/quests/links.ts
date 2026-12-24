/**
 * What a quest links to in the world register: where it comes from and who
 * else is involved (hidden links, 2026-12-25; the same rule as
 * src/lib/world/links.ts). A quest players read must not name the id of a
 * place, organization or person kept for DM roles, because their browsers
 * decrypt the whole payload. Such links stand in the quest's secret row
 * (`QuestSecretPayload.links`), those involved with their name and role, since
 * a name alone tells of them too. `loadQuestBook` puts both together for DM
 * roles, `saveQuest` takes them apart.
 *
 * Hidden is hidden whoever reads the quest, drafts included, so releasing one
 * needs no second look. The quest itself always wins: a link named there
 * counts, whatever the secret row still says after an interrupted save.
 */
import { parseWorldRef } from '../world';
import { splitByReaders, type VisibilityOf } from '../world/links';
import type { HiddenQuestLinks, QuestInvolved, QuestPayload } from './quest';

export type LinkedQuest = Pick<QuestPayload, 'origin' | 'involved'>;

export interface SplitQuest {
  /** Stays in the quest */
  open: LinkedQuest;
  /** Goes into the secret row; undefined without anything hidden */
  hidden: HiddenQuestLinks | undefined;
}

const keyOf = (entry: QuestInvolved): string => `${entry.role} ${entry.ref ?? ''}`;

/** Every link by name: the origin, and who is involved by role and entry */
function linksOf(quest: LinkedQuest): Record<string, string | null> {
  const links: Record<string, string | null> = { origin: quest.origin.worldId };
  for (const entry of quest.involved) {
    const id = parseWorldRef(entry.ref);
    if (id) links[keyOf(entry)] = id;
  }
  return links;
}

/** Whether any link points into the world register, so its readers matter */
export const linksWorld = (quest: LinkedQuest): boolean => Object.values(linksOf(quest)).some((id) => id !== null);

/** `stored`: the quest as it is on the server; null for a new one */
export function splitQuestLinks(quest: LinkedQuest, stored: LinkedQuest | null, visibilityOf: VisibilityOf): SplitQuest {
  const links = linksOf(quest);
  const { hidden } = splitByReaders(Object.keys(links), links, stored && linksOf(stored), visibilityOf);
  const secret = (entry: QuestInvolved) => Boolean(hidden[keyOf(entry)]);
  const involved = quest.involved.flatMap((entry, at) => (secret(entry) ? [{ at, ...entry }] : []));
  return {
    open: { origin: { ...quest.origin, worldId: hidden.origin ? null : quest.origin.worldId }, involved: quest.involved.filter((entry) => !secret(entry)) },
    hidden: hidden.origin || involved.length > 0 ? { ...(hidden.origin ? { originId: hidden.origin } : {}), ...(involved.length > 0 ? { involved } : {}) } : undefined,
  };
}

/** The quest as DM roles see it: everybody involved at their old place in the list */
export function mergeQuestLinks<Q extends LinkedQuest>(quest: Q, hidden: HiddenQuestLinks | undefined): Q {
  if (!hidden) return quest;
  const named = new Set(quest.involved.map(keyOf));
  const involved = [...quest.involved];
  for (const { at, ...entry } of [...(hidden.involved ?? [])].sort((a, b) => a.at - b.at)) if (!named.has(keyOf(entry))) involved.splice(at, 0, entry);
  return { ...quest, origin: { ...quest.origin, worldId: quest.origin.worldId ?? hidden.originId ?? null }, involved };
}

/** Both together, while the quest still names the one or not yet the other */
export function joinHidden(before: HiddenQuestLinks | undefined, next: HiddenQuestLinks): HiddenQuestLinks {
  const named = new Set((next.involved ?? []).map(keyOf));
  const involved = [...(next.involved ?? []), ...(before?.involved ?? []).filter((entry) => !named.has(keyOf(entry)))];
  const originId = next.originId ?? before?.originId;
  return { ...(originId ? { originId } : {}), ...(involved.length > 0 ? { involved } : {}) };
}

/** The quest row as it stands on the server, for writers that change nothing else of it than its readers */
export const storedQuest = (quest: { payload: QuestPayload; stored: LinkedQuest }): QuestPayload => ({ ...quest.payload, ...quest.stored });
