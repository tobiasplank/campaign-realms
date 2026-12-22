/**
 * Reaction prompts (plan 20261215_plan_encounter_gui.md, G5): when a reader's
 * own character is attacked or has to save, its player is asked whether it
 * reacts. The prompt lasts the campaign's reaction time (module options);
 * without an answer the character doesn't react. Nothing is stored: the
 * prompt is a reading of the derived state. DM roles are asked the same way
 * for the creatures they run whose stat block has a Reaction (Parry), when a
 * player character attacks them (`dmReactionTriggers`).
 */
import type { EncounterEvent } from './events';
import type { Combatant, EncounterState } from './state';

/** An attack or save action against one of the reader's characters */
export interface ReactionTrigger {
  /** `<seq>:<target>`, stable for one prompt */
  key: string;
  seq: number;
  /** The reader's character that may react */
  target: string;
  /** Who attacked or forced the save */
  actor: string;
  /** The action's name */
  name: string;
  kind: 'attack' | 'save';
}

/**
 * The newest attack or save action per own character that came after `since`
 * (the last record when the reader opened the fight, so a reload asks
 * nothing again), from someone else, while the character still has its
 * Reaction and stands in the fight (not dying or dead: S4, a revived one is asked again).
 */
export function reactionTriggers(state: EncounterState, own: (item: Combatant) => boolean, since: number, from: (item: Combatant) => boolean = (item) => !own(item)): ReactionTrigger[] {
  if (state.ended) return [];
  const byPid = new Map(state.combatants.map((item) => [item.pid, item]));
  const newest = new Map<string, ReactionTrigger>();
  for (const record of state.attacks) {
    if (record.seq <= since || record.outcome === 'void' || (record.kind !== 'attack' && record.kind !== 'save')) continue;
    const target = byPid.get(record.target);
    const actor = byPid.get(record.pid);
    if (!target || !actor || !own(target) || !from(actor)) continue;
    if (target.health === 'defeated' || target.pc?.dying || target.pc?.dead || target.gaveUp || target.spent.includes('reaction')) continue;
    const previous = newest.get(target.pid);
    if (previous && previous.seq >= record.seq) continue;
    newest.set(target.pid, { key: `${record.seq}:${target.pid}`, seq: record.seq, target: target.pid, actor: actor.pid, name: record.name, kind: record.kind });
  }
  return [...newest.values()].sort((a, b) => a.seq - b.seq);
}

/** Creatures the DM roles run that have a Reaction in their stat block */
const reactsByStatBlock = (item: Combatant): boolean => !item.characterId && item.attacks.some((option) => option.cost === 'reaction');

/** DM prompts: attacks of player characters on creatures with a stat block Reaction (saves have none to answer) */
export const dmReactionTriggers = (state: EncounterState, since: number): ReactionTrigger[] =>
  reactionTriggers(state, reactsByStatBlock, since, (item) => !!item.characterId).filter((item) => item.kind === 'attack');

/** The last record the reader has seen, the start for `reactionTriggers` */
export const lastRecordSeq = (state: EncounterState): number => state.attacks.reduce((max, record) => Math.max(max, record.seq), 0);

/** How long after resuming a page that opens the fight still asks again */
const RESUMED_MS = 2 * 60_000;

/**
 * The start for `reactionTriggers` when the fight opens. A prompt whose time
 * still ran when the fight was paused is asked again in full after it was
 * resumed (plan 20261221_plan_next_stage/02, phase 4).
 */
export function reactionStart(state: EncounterState, events: readonly EncounterEvent[], reactionSeconds: number, now: number): number {
  const last = lastRecordSeq(state);
  const pause = state.pauses.at(-1);
  if (!pause?.resumedAt || last === 0 || last > pause.seq || now - Date.parse(pause.resumedAt) > RESUMED_MS) return last;
  const at = events.find((entry) => entry.seq === last)?.createdAt;
  return at && Date.parse(pause.pausedAt) - Date.parse(at) < reactionSeconds * 1000 ? last - 1 : last;
}
