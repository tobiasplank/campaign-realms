/**
 * Experience points of a distribution on their way to the server
 * (distributionAward.ts): when the answer gets lost nobody knows whether they
 * are stored. The same ones go out again under the same ids and count once;
 * before changed ones go out the page looks whether the first are stored.
 */
export interface Sending<P> {
  /** What it hands out */
  plan: P;
  /** The id of each ledger entry */
  entryIds: Record<string, string>;
  /** `unclear`: an answer got lost, it may be stored */
  state: 'open' | 'unclear' | 'stored';
}

/** The attempt the next click sends: the last one while it hands out the same, otherwise a new one */
export function sendingOf<P>(last: Sending<P> | null, plan: P): Sending<P> {
  if (last && JSON.stringify(last.plan) === JSON.stringify(plan)) return last;
  return { plan, entryIds: {}, state: 'open' };
}

/** The id of an entry, the same in every try of this attempt */
export const entryIdOf = (sending: Sending<unknown>, holder: string, newId: () => string): string => (sending.entryIds[holder] ??= newId());
