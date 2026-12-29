/**
 * The checks a DM role asks several characters for at once (plan
 * documentation/20261229_plan_fight_field.md, asking for rolls) and what came
 * back: the request says whether it still waits, the dice stream how it was
 * rolled. The Difficulty Class goes nowhere; it is kept with the list in this
 * tab, which holds ids and numbers only.
 */
import type { StreamRoll } from '../campaign/rollStream';
import type { CheckEntry } from '../encounters/checks';
import type { RollAsk } from './requests';
import { ABILITIES, SKILLS } from '../srd/vocabulary';
import { hasOnly, isInt, isObject, isUuid } from '../validate';

export const DC_MIN = 1;
export const DC_MAX = 40;
/** Lists that stay in view; older ones go */
export const ASKED_MAX = 5;
/** A list from an earlier evening says nothing any more */
const KEEP_MS = 6 * 60 * 60 * 1000;
/** Characters asked at once */
const PEOPLE_MAX = 40;

export interface AskedPerson {
  characterId: string;
  requestId: string;
  /** When the server stored the request, in ms */
  at: number;
}

export interface AskedCheck {
  /** Key of the check (`checkEntries`) */
  check: string;
  dc: number | null;
  people: AskedPerson[];
}

export type AskAnswer =
  | { kind: 'waiting' }
  /** `made`: null without a Difficulty Class */
  | { kind: 'rolled'; total: number; made: boolean | null }
  /** Declined, withdrawn, or a condition fails the save without a roll */
  | { kind: 'none' };

const CHECK_KEYS: ReadonlySet<string> = new Set([...SKILLS.map((skill) => `skill:${skill}`), ...ABILITIES.flatMap((ability) => [`check:${ability}`, `save:${ability}`])]);

/** The roll as the sheet of the asked character makes it; null where its value is not known */
export const askOf = (entry: CheckEntry, label: string): RollAsk | null => (entry.modifier === null ? null : { type: 'd20', kind: entry.kind, label, modifier: entry.modifier, ability: entry.ability });

export interface Asked {
  /** Text of the roll as it was sent */
  label: string;
  dc: number | null;
  person: AskedPerson;
  name: string;
  ownerId: string;
  /** The same character was asked for the same check again at this time */
  until: number | null;
  /** The request is still on the server; null while that is not known */
  waiting: boolean | null;
}

/** What came of one asked roll; the last roll counts, so a repeated d20 replaces the first */
export function answerOf({ label, dc, person, name, ownerId, until, waiting }: Asked, rolls: readonly StreamRoll[]): AskAnswer {
  if (waiting !== false) return { kind: 'waiting' };
  let last: { at: number; total: number } | null = null;
  for (const roll of rolls) {
    const at = Date.parse(roll.createdAt);
    if (roll.senderId !== ownerId || roll.characterName !== name || roll.occasion.kind !== 'sheet' || roll.total === undefined) continue;
    // "Perception, repeated"
    if (!roll.occasion.label.includes(label) || at < person.at || (until !== null && at >= until)) continue;
    if (!last || at >= last.at) last = { at, total: roll.total };
  }
  return last ? { kind: 'rolled', total: last.total, made: dc === null ? null : last.total >= dc } : { kind: 'none' };
}

/** When the same character was asked for the same check the next time */
export function askedAgain(list: readonly AskedCheck[], check: string, person: AskedPerson): number | null {
  const later = list.flatMap((asked) => (asked.check === check ? asked.people.filter((other) => other.characterId === person.characterId && other.at > person.at).map(({ at }) => at) : []));
  return later.length > 0 ? Math.min(...later) : null;
}

function parsePerson(value: unknown): AskedPerson | null {
  if (!isObject(value) || !hasOnly(value, ['characterId', 'requestId', 'at'])) return null;
  const { characterId, requestId, at } = value;
  return isUuid(characterId) && isUuid(requestId) && isInt(at, 0, Number.MAX_SAFE_INTEGER) ? { characterId, requestId, at } : null;
}

function parseAsked(value: unknown): AskedCheck | null {
  if (!isObject(value) || !hasOnly(value, ['check', 'dc', 'people'])) return null;
  const { check, dc, people } = value;
  if (typeof check !== 'string' || !CHECK_KEYS.has(check)) return null;
  if (dc !== null && !isInt(dc, DC_MIN, DC_MAX)) return null;
  if (!Array.isArray(people) || people.length === 0 || people.length > PEOPLE_MAX) return null;
  const parsed = people.map(parsePerson);
  return parsed.every((person) => person !== null) ? { check, dc, people: parsed } : null;
}

/** Strict parser for the list this tab keeps; null when it is none */
export function parseAskedChecks(value: unknown): AskedCheck[] | null {
  if (!Array.isArray(value) || value.length > ASKED_MAX) return null;
  const parsed = value.map(parseAsked);
  return parsed.every((asked) => asked !== null) ? parsed : null;
}

const keyOf = (userId: string, campaignId: string) => `realm-asked-checks:${userId}:${campaignId}`;

export function storedAskedChecks(userId: string, campaignId: string, now = Date.now()): AskedCheck[] {
  try {
    const list = parseAskedChecks(JSON.parse(window.sessionStorage.getItem(keyOf(userId, campaignId)) ?? '[]')) ?? [];
    return list.filter(({ people }) => people.some(({ at }) => now - at < KEEP_MS));
  } catch {
    return [];
  }
}

export function storeAskedChecks(userId: string, campaignId: string, list: readonly AskedCheck[]): void {
  try {
    window.sessionStorage.setItem(keyOf(userId, campaignId), JSON.stringify(list));
  } catch {
    // Without storage the list ends with this page; the rolls stand in the chat
  }
}
