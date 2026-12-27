/**
 * What a DM role sees while it hands over the values after a fight
 * (`DeleteFightDialog`): the sheets as they were read, the values it changed
 * and whose sheet changed since. Every reading compares all sheets, not only
 * those just handed over, so what the DM role changed never replaces values
 * it has not seen. Pure.
 */
import { sameResult, type FightResult, type ResultValues } from './result';

/** A character in the form; without values when they can't be read here */
export interface Read {
  values: { result: FightResult } | null;
}

export interface HandOverForm<P extends Read> {
  /** Null until the sheets were read once */
  people: ReadonlyMap<string, P> | null;
  /** Values the DM role changed before handing them over */
  changed: ReadonlyMap<string, ResultValues>;
  /** Whose sheet changed after the DM role had seen it: shown anew and asked again */
  renewed: ReadonlySet<string>;
}

export const EMPTY_FORM = { people: null, changed: new Map(), renewed: new Set() } satisfies HandOverForm<Read>;

/** Whether the DM role saw these values: read before, and nothing changed since */
export function stillSeen<P extends Read>(form: HandOverForm<P>, fresh: ReadonlyMap<string, P>, id: string): boolean {
  const [before, now] = [form.people?.get(id)?.values, fresh.get(id)?.values];
  return !!before && !!now && sameResult(before.result, now.result);
}

/** Sheets were read again; whom the reading left out stays as before. Whoever changed loses what the DM role had typed for the old values; an earlier notice stays until it hands over */
export function readAgain<P extends Read>(form: HandOverForm<P>, fresh: ReadonlyMap<string, P>): HandOverForm<P> {
  const other = [...(form.people ?? [])].filter(([id, person]) => person.values && fresh.has(id) && !stillSeen(form, fresh, id)).map(([id]) => id);
  return { people: new Map([...(form.people ?? []), ...fresh]), changed: new Map([...form.changed].filter(([id]) => !other.includes(id))), renewed: new Set([...form.renewed, ...other]) };
}

/** Handed over: nothing is left to notice */
export const handedOver = <P extends Read>(form: HandOverForm<P>, id: string): HandOverForm<P> => ({ ...form, renewed: new Set([...form.renewed].filter((item) => item !== id)) });
