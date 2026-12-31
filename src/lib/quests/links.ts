/**
 * What a quest links to in the world register: where it comes from and who
 * else is involved (hidden links, 2026-12-25; the same rule as
 * src/lib/world/links.ts). A quest players read must not name the id of a
 * place, organization or person kept for DM roles, because their browsers
 * decrypt the whole payload. Such links stand in the quest's secret row
 * (`QuestSecretPayload.links`), those involved with their name and role, since
 * a name alone tells of them too. For a hidden origin `HIDDEN_LINK` stands in
 * the quest, so its readers see that it comes from an unknown place.
 * `loadQuestBook` puts both together for DM roles, `saveQuest` takes them
 * apart.
 *
 * Hidden is hidden whoever reads the quest, drafts included, so releasing one
 * needs no second look. The quest itself always wins: a link named there
 * counts, whatever the secret row still says after an interrupted save.
 */
import { keyedRowId } from '../crypto/rowId';
import { parseWorldRef } from '../world';
import { HIDDEN_LINK, knownLink, splitByReaders, type VisibilityOf } from '../world/links';
import { itemSecretsOf, joinItemSecrets, type QuestItem } from './questItems';
import { parseQuestSecret, type HiddenQuestLinks, type QuestInvolved, type QuestPayload, type QuestSecretPayload } from './quest';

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
    open: { origin: { ...quest.origin, worldId: hidden.origin ? HIDDEN_LINK : quest.origin.worldId }, involved: quest.involved.filter((entry) => !secret(entry)) },
    hidden: hidden.origin || involved.length > 0 ? { ...(hidden.origin ? { originId: hidden.origin } : {}), ...(involved.length > 0 ? { involved } : {}) } : undefined,
  };
}

/** The quest as DM roles see it: everybody involved at their old place in the list */
export function mergeQuestLinks<Q extends LinkedQuest>(quest: Q, hidden: HiddenQuestLinks | undefined): Q {
  if (!hidden) return quest;
  const named = new Set(quest.involved.map(keyOf));
  const involved = [...quest.involved];
  for (const { at, ...entry } of [...(hidden.involved ?? [])].sort((a, b) => a.at - b.at)) if (!named.has(keyOf(entry))) involved.splice(at, 0, entry);
  return { ...quest, origin: { ...quest.origin, worldId: knownLink(quest.origin.worldId) ?? hidden.originId ?? quest.origin.worldId }, involved };
}

/** Both together, while the quest still names the one or not yet the other */
export function joinHidden(before: HiddenQuestLinks | undefined, next: HiddenQuestLinks): HiddenQuestLinks {
  const named = new Set((next.involved ?? []).map(keyOf));
  const involved = [...(next.involved ?? []), ...(before?.involved ?? []).filter((entry) => !named.has(keyOf(entry)))];
  const originId = next.originId ?? before?.originId;
  return { ...(originId ? { originId } : {}), ...(involved.length > 0 ? { involved } : {}) };
}

/** Whether the quest as it is on the server still names something that belongs in the secret row */
export function namesHidden(stored: LinkedQuest, hidden: HiddenQuestLinks): boolean {
  const named = new Set(stored.involved.map(keyOf));
  return (hidden.originId !== undefined && stored.origin.worldId === hidden.originId) || (hidden.involved ?? []).some((entry) => named.has(keyOf(entry)));
}

/** Id of a new secret row: two browsers that hide a link at the same time write the same one, so one of them is refused */
export const questSecretRowId = (campaignId: string, questId: string, dmKey: Uint8Array): Promise<string> => keyedRowId('quest-secret', campaignId, questId, dmKey);

export const emptySecret = (questId: string): QuestSecretPayload => ({ v: 1, questId, notes: '', objectives: [] });

export const isEmptySecret = ({ notes, objectives, paid, paying, ignoredDeadline, links, items, needs }: QuestSecretPayload): boolean => !notes && objectives.length === 0 && !paid?.length && !paying && !ignoredDeadline && !links && !items?.length && !needs;

/** The row without objectives the quest itself shows by now */
export const withoutShown = (secret: QuestSecretPayload, shown: ReadonlySet<string>): QuestSecretPayload =>
  secret.objectives.some((objective) => shown.has(objective.id)) ? { ...secret, objectives: secret.objectives.filter((objective) => !shown.has(objective.id)) } : secret;

const paragraphs = (text: string): string => `\n\n${text.trim()}\n\n`;

/** Both notes below each other; one that holds the other already stays as it is, so joining twice adds nothing twice */
const joinNotes = (first: string, second: string): string =>
  paragraphs(first).includes(paragraphs(second)) || !second.trim() ? first : paragraphs(second).includes(paragraphs(first)) || !first.trim() ? second : `${first.trim()}\n\n${second.trim()}`;

function joinSecrets(first: QuestSecretPayload, second: QuestSecretPayload): QuestSecretPayload {
  const known = new Set(first.objectives.map((objective) => objective.id));
  const paid = [...new Set([...(first.paid ?? []), ...(second.paid ?? [])])];
  const ignoredDeadline = first.ignoredDeadline ?? second.ignoredDeadline;
  const links = first.links && second.links ? joinHidden(second.links, first.links) : (first.links ?? second.links);
  return {
    v: 1,
    questId: first.questId,
    notes: joinNotes(first.notes, second.notes),
    objectives: [...first.objectives, ...second.objectives.filter((objective) => !known.has(objective.id))],
    ...(paid.length > 0 ? { paid } : {}),
    ...(first.paying || second.paying ? { paying: { ...second.paying, ...first.paying } } : {}),
    ...(ignoredDeadline ? { ignoredDeadline } : {}),
    ...(links ? { links } : {}),
    ...joinItemSecrets(itemSecretsOf(second), itemSecretsOf(first)),
  };
}

/**
 * What several secret rows of one quest say together, newest first: notes
 * below each other, objectives, paid parts and links of all, and the newer
 * one where two say different things. Should that be too large to store, the
 * row that is written to (`first`) comes before the others, and whatever
 * finds no room stays in its own row (`kept`): nothing is cut off.
 */
export function gatherSecrets<R extends { payload: QuestSecretPayload }>(questId: string, first: R, newest: readonly R[]): { payload: QuestSecretPayload; kept: R[] } {
  const all = joinAll(questId, newest);
  return all.kept.length === 0 ? all : joinAll(questId, [first, ...newest.filter((row) => row !== first)]);
}

function joinAll<R extends { payload: QuestSecretPayload }>(questId: string, rows: readonly R[]): { payload: QuestSecretPayload; kept: R[] } {
  const kept: R[] = [];
  let payload = emptySecret(questId);
  for (const row of rows) {
    const joined = joinSecrets(payload, row.payload);
    if (parseQuestSecret(joined)) payload = joined;
    else kept.push(row);
  }
  return { payload, kept };
}

/** What the quest row itself names, where DM roles know more */
export type StoredParts = LinkedQuest & { items?: QuestItem[] };

/** The quest row as it stands on the server, for writers that change nothing else of it than its readers */
export const storedQuest = (quest: { payload: QuestPayload; stored: StoredParts }): QuestPayload => ({ ...quest.payload, ...quest.stored });
