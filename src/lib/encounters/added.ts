/**
 * What this browser added to the running fight last (plan
 * 20261221_plan_next_stage/05): until the loaded fight holds it, another
 * participant would be checked against a list that lacks the one before, and
 * the same character could join twice.
 */
import type { LoadedEncounter } from './client';

export interface Added {
  encounterId: string;
  /** The last event of it */
  seq: number;
}

export const awaitsAdded = (loaded: Pick<LoadedEncounter, 'encounter' | 'events'> | null, added: Added | null): boolean =>
  added !== null && loaded?.encounter?.id === added.encounterId && (loaded.events.at(-1)?.seq ?? 0) < added.seq;
