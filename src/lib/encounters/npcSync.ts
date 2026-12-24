/**
 * Books changes to NPCs in a running encounter into their play state:
 * damage, healing, temporary hit points and conditions. Pure: a DM role's
 * browser calls it with the derived encounter state. Like player
 * characters, the play state remembers the last booked event, so each
 * change counts once even with several DM roles or tabs. Stat block NPCs
 * follow the companion rules, NPCs with class levels the character rules.
 */
import { LEGENDARY_LIMIT, setUsed, spendLegendary, withCompanion, type NpcStatBlockPlay } from '../npcs/statBlock';
import { LEGENDARY_ACTIONS, LEGENDARY_RESISTANCE } from './events';
import { damageCompanion, healCompanion, setCompanionCondition, setCompanionTempHp } from '../play/companions';
import { addChased, applyDamage, heal, setCondition, setExhaustion, setTempHp, type BookedFight, type CharacterPlayState, type PlayLimits } from '../play/state';
import { markerOf, withMarker } from './markers';
import type { EncounterState, NpcEffect } from './state';

export interface BookedNpc<T> {
  state: T;
  /** Changes booked this time */
  booked: number;
}

/** NPC ids in the encounter with the number of their latest change */
export function npcChanges(derived: EncounterState): Map<string, number> {
  const npcOf = new Map(derived.combatants.flatMap((item) => (item.npcId ? [[item.pid, item.npcId] as const] : [])));
  const latest = new Map<string, number>();
  for (const effect of derived.npcEffects) {
    const npcId = npcOf.get(effect.pid);
    if (npcId) latest.set(npcId, Math.max(latest.get(npcId) ?? 0, effect.seq));
  }
  return latest;
}

function book<T extends { encounter?: { id: string; seq: number }; fights?: BookedFight[] }>(state: T, encounterId: string, derived: EncounterState, npcId: string, open: ReadonlySet<string> | undefined, apply: (state: T, effect: NpcEffect) => T): BookedNpc<T> {
  const pids = new Set(derived.combatants.filter((item) => item.npcId === npcId).map((item) => item.pid));
  const after = markerOf(state, encounterId)?.seq ?? 0;
  let next = state;
  let booked = 0;
  let last = after;
  for (const effect of derived.npcEffects) {
    if (effect.seq <= after || !pids.has(effect.pid)) continue;
    next = apply(next, effect);
    booked++;
    last = effect.seq;
  }
  return booked === 0 ? { state, booked } : { state: withMarker(next, { id: encounterId, seq: last }, open), booked };
}

/** NPCs with class levels: the character rules (death saves, massive damage) */
export function bookNpcBuild(state: CharacterPlayState, limits: PlayLimits, encounterId: string, derived: EncounterState, npcId: string, open?: ReadonlySet<string>): BookedNpc<CharacterPlayState> {
  return book(state, encounterId, derived, npcId, open, (next, effect) => {
    switch (effect.change) {
      case 'damage':
        return applyDamage(next, limits, effect.amount, effect.critical);
      case 'heal':
        return heal(next, limits, effect.amount);
      case 'temp':
        return setTempHp(next, effect.amount);
      case 'condition':
        return setCondition(next, effect.condition, effect.on);
      case 'exhaustion':
        return effect.chased ? addChased(next) : setExhaustion(next, (next.exhaustion ?? 0) + 1);
      case 'spent':
        // Class levels have no stat block abilities
        return next;
    }
  });
}

/** Spent uses as the NPC page counts them: legendary counters, or `used` of a limited entry */
function withSpent(play: NpcStatBlockPlay, key: string, spent: number): NpcStatBlockPlay {
  if (key === LEGENDARY_ACTIONS || key === LEGENDARY_RESISTANCE) {
    const counter = key === LEGENDARY_ACTIONS ? 'legendaryActions' : 'legendaryResistances';
    return spendLegendary(play, counter, LEGENDARY_LIMIT, spent - (play[counter] ?? 0));
  }
  return setUsed(play, key, spent, { kind: 'day', uses: LEGENDARY_LIMIT });
}

/** Stat block NPCs: the companion rules within the stat block's hit points */
export function bookNpcStatBlock(play: NpcStatBlockPlay, maxHp: number, encounterId: string, derived: EncounterState, npcId: string, open?: ReadonlySet<string>): BookedNpc<NpcStatBlockPlay> {
  return book(play, encounterId, derived, npcId, open, (next, effect) =>
    // Stat blocks keep no Exhaustion: it counts within the pursuit only
    effect.change === 'exhaustion' ? next : effect.change === 'spent' ? withSpent(next, effect.key, effect.spent) : withCompanion(next, (companion) => {
      switch (effect.change) {
        case 'damage':
          return damageCompanion(companion, maxHp, effect.amount);
        case 'heal':
          return healCompanion(companion, effect.amount);
        case 'temp':
          return setCompanionTempHp(companion, effect.amount);
        case 'condition':
          return setCompanionCondition(companion, effect.condition, effect.on);
      }
    }),
  );
}
