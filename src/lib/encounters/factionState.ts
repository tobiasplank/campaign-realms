/**
 * Reading the factions of a running fight (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1): the camp of
 * each combatant as the players see it, who is hostile to whom, and the
 * events with which DM roles reveal a faction. Fights without factions go by
 * their sides, as they always did.
 */
import { formatMessage } from '../ui/format';
import type { OutgoingEvent } from './client';
import { unveilEvent } from './conceal';
import { campFor, campRelation, relationOf, type FactionRelation } from './factions';
import { campOf } from './sides';
import type { Combatant, EncounterState, FactionMark, FightFaction } from './stateTypes';

/** The players' own faction; null in a fight without factions */
export const ownFaction = (state: Pick<EncounterState, 'factions'>): FightFaction | null => state.factions.find((item) => item.side === 'players') ?? null;

/** Players can't place this combatant: it belongs to a faction they don't know */
export const isUnknown = (item: Pick<Combatant, 'faction' | 'hidden' | 'side'>): boolean => !item.faction && item.hidden && item.side === 'neutral';

/** Settles every combatant's camp after a change of factions or relations */
export function campsOf(state: EncounterState): void {
  const ours = ownFaction(state);
  for (const item of [...state.combatants, ...state.reserve.map((entry) => entry.item)]) item.camp = ours && item.faction ? campFor(relationOf(state.relations, ours, item.faction)) : campOf(item.side);
}

/** How two combatants stand to each other */
export function relationBetween(state: Pick<EncounterState, 'relations'>, a: Combatant, b: Combatant): FactionRelation {
  return a.faction && b.faction ? relationOf(state.relations, a.faction, b.faction) : campRelation(a.camp, b.camp);
}

/** Whether `other` is an opponent of `actor`. Without factions neutral ones oppose everyone, as before */
export function opposes(state: Pick<EncounterState, 'relations' | 'factions'>, actor: Combatant, other: Combatant): boolean {
  if (actor.pid === other.pid) return false;
  if (state.factions.length > 0) return relationBetween(state, actor, other) === 'hostile';
  return actor.side === 'neutral' || other.side === 'neutral' || (actor.side === 'enemies') !== (other.side === 'enemies');
}

/** Whether an attack may well be meant for `other`: an opponent, or someone players can't place yet (its heading says so) */
export const mayBeFoe = (state: Pick<EncounterState, 'relations' | 'factions'>, actor: Combatant, other: Combatant): boolean => actor.pid !== other.pid && (isUnknown(other) || opposes(state, actor, other));

/**
 * Shows a hidden faction to everyone (DM roles): the faction with its
 * relations to those the players know, its members, and their names and
 * pictures. Empty when it isn't hidden.
 */
export function revealFaction(state: EncounterState, id: string): OutgoingEvent[] {
  const found = state.factions.find((item) => item.id === id);
  if (!found?.hidden) return [];
  const { hidden: _hidden, ...faction } = found;
  const known = new Set(state.factions.flatMap((item) => (item.hidden && item.id !== id ? [] : [item.id])));
  const relations = state.relations.filter((item) => (item.a === id || item.b === id) && known.has(item.a) && known.has(item.b));
  const members = state.combatants.filter((item) => item.faction?.id === id);
  return [
    { scope: 'all', event: { t: 'factions', factions: [faction], ...(relations.length > 0 ? { relations } : {}) } },
    ...(members.length > 0 ? [{ scope: 'all' as const, event: { t: 'belong' as const, faction: id, pids: members.map((item) => item.pid) } }] : []),
    ...members.flatMap((item): OutgoingEvent[] => {
      const event = unveilEvent(state, item.pid);
      return event ? [{ scope: 'all', event }] : [];
    }),
  ];
}

/** A changed relation; one of a hidden faction stays with the DM roles until it is revealed */
export function relateEvent(state: EncounterState, a: string, b: string, relation: FactionRelation): OutgoingEvent {
  const secret = state.factions.some((item) => item.hidden && (item.id === a || item.id === b));
  return { scope: secret ? 'gm' : 'all', event: { t: 'relate', a, b, relation } };
}

/** Lines of news above a fight at most */
const NEWS_MAX = 3;

/** What changed about the factions since the turn began: the last word on each pair, newest first */
export function factionNews(state: Pick<EncounterState, 'factionMarks' | 'turnSeq'>): FactionMark[] {
  const told = new Set<string>();
  return state.factionMarks
    .filter((mark) => mark.seq > state.turnSeq)
    .reverse()
    .filter((mark) => {
      const about = mark.kind === 'reveal' ? mark.faction : [mark.a, mark.b].sort().join(' ');
      return !told.has(about) && told.add(about);
    })
    .slice(0, NEWS_MAX);
}

/** What changed, for the log, the chat's lines and the news line; null when the reader doesn't know a faction of it */
export function factionMarkText(state: Pick<EncounterState, 'factions'>, mark: FactionMark, texts: Record<FactionRelation | 'reveal', string>): string | null {
  const nameOf = (id: string) => state.factions.find((item) => item.id === id)?.name;
  if (mark.kind === 'reveal') {
    const name = nameOf(mark.faction);
    return name === undefined ? null : formatMessage(texts.reveal, { name });
  }
  const [a, b] = [nameOf(mark.a), nameOf(mark.b)];
  return a === undefined || b === undefined ? null : formatMessage(texts[mark.relation], { a, b });
}
