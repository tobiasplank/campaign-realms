/**
 * Hands every state of the running and the paused fights to the code that
 * books changes to NPCs (`src/lib/encounters/npcBooking.ts`), for DM roles.
 * That code loads at once when there is a fight with NPCs, never with the
 * page. What the page shows until then is kept and booked in its order, also
 * when the fight is over by the time the code is there.
 */
import { useEffect, useRef } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { LoadedEncounter } from '../../lib/encounters/client';
import type { NpcBooker, NpcWork } from '../../lib/encounters/npcBooking';
import { stateOf } from '../../lib/encounters/openedFights';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { reportFailure } from '../base/Later';

/** Books with code that is on its way: nothing handed over before it arrives, or while it can't be had, is left out */
export function lateBooker(load: () => Promise<{ npcBooker: () => NpcBooker }>, onFailure: (err: unknown) => void): (work: NpcWork) => void {
  const waiting: NpcWork[] = [];
  let booker: Promise<NpcBooker> | null = null;
  return (work) => {
    waiting.push(work);
    booker ??= load().then(({ npcBooker }) => npcBooker());
    booker.then(
      (book) => {
        for (const next of waiting.splice(0)) void book(next);
      },
      (err: unknown) => {
        if (booker === null) return;
        booker = null;
        onFailure(err);
      },
    );
  };
}

/** Whether a fight has NPCs; those of paused fights show only once they are opened */
export const mayChangeNpcs = (loaded: LoadedEncounter): boolean => {
  if (loaded.paused.length > 0) return true;
  if (!loaded.encounter) return false;
  const { combatants, reserve } = stateOf(loaded);
  return combatants.some((item) => item.npcId) || reserve.some(({ item }) => item.npcId);
};

interface NpcBookingInput {
  campaignId: string;
  identity: Identity;
  /** Null until loaded; nothing is booked without them */
  keys: CampaignKeys | null;
  loaded: LoadedEncounter | null;
  sources: readonly ContentSource[];
}

export function useNpcBooking({ campaignId, identity, keys, loaded, sources }: NpcBookingInput): void {
  const book = useRef<((work: NpcWork) => void) | null>(null);
  useEffect(() => {
    // Once there, it also hears of the end: something may have waited for a DM's confirmation
    if (!keys || !loaded || (!book.current && !mayChangeNpcs(loaded))) return;
    // Without that code the NPCs keep their old hit points, so a failure is told
    book.current ??= lateBooker(
      () => import('../../lib/encounters/npcBooking'),
      (err) => reportFailure(err, false),
    );
    book.current({ campaignId, identity, keys, loaded, sources });
  }, [campaignId, identity, keys, loaded, sources]);
}
