/**
 * What the cards of prepared fights show beside their own fields (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): the picture of
 * the strongest opponent and the difficulty for the characters on our side.
 * Both come from the list of monsters the page has anyway, never from the
 * stat blocks.
 */
import { useEffect, useState } from 'react';
import { strongestParticipant } from '../../lib/encounters/card';
import { difficultyOf, partyBudget, type Difficulty } from '../../lib/encounters/difficulty';
import type { CombatantImage } from '../../lib/encounters/events';
import { loadOpponentXp } from '../../lib/encounters/opponents';
import type { PreparedParticipant } from '../../lib/encounters/prepared';
import { factsKey, opponentGroups, opponentsXp } from '../../lib/encounters/reward';
import { sourceKey, type OpenEncounter } from '../../lib/encounters/sources';
import type { MonsterData } from '../../lib/srd/schema';

export interface PreparedFacts {
  image: CombatantImage | null;
  /** Null without characters on our side or without XP values */
  difficulty: Difficulty | null;
}

interface PreparedFactsInput {
  /** Null while loading */
  prepared: readonly OpenEncounter[] | null;
  /** Campaign creatures by content id */
  creatures: ReadonlyMap<string, Partial<MonsterData>>;
  levelsOf: (participants: readonly PreparedParticipant[]) => number[];
  imagesFor: (participants: readonly PreparedParticipant[]) => Promise<ReadonlyMap<string, CombatantImage>>;
}

export function usePreparedFacts({ prepared, creatures, levelsOf, imagesFor }: PreparedFactsInput): ReadonlyMap<string, PreparedFacts> {
  const [facts, setFacts] = useState<ReadonlyMap<string, PreparedFacts>>(new Map());
  useEffect(() => {
    if (!prepared || prepared.length === 0) return;
    let active = true;
    void (async () => {
      const keys = prepared.flatMap((item) => opponentGroups(item.payload.participants).flatMap((group) => factsKey(group) ?? []));
      const known = await loadOpponentXp(keys, creatures);
      const images = await imagesFor(prepared.flatMap((item) => item.payload.participants.filter((participant) => participant.side === 'enemies')));
      const imageOf = (participant: PreparedParticipant) => images.get(sourceKey(participant.source, participant.ref)) ?? null;
      const xpOf = (participant: PreparedParticipant) => known.get(factsKey(participant) ?? '')?.xp ?? 0;
      if (!active) return;
      setFacts(
        new Map(
          prepared.map((item) => {
            const lead = strongestParticipant(item.payload.participants, xpOf, (participant) => imageOf(participant) !== null);
            const levels = levelsOf(item.payload.participants);
            const xp = item.payload.xp ?? opponentsXp(item.payload.participants, known);
            return [item.id, { image: lead && imageOf(lead), difficulty: levels.length > 0 && xp > 0 ? difficultyOf(xp, partyBudget(levels)) : null }];
          }),
        ),
      );
    })().catch((err: unknown) => console.error('[encounters] Loading pictures and difficulty of the prepared fights failed:', err));
    return () => {
      active = false;
    };
  }, [prepared, creatures, levelsOf, imagesFor]);
  return facts;
}
