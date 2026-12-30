/**
 * The checks a DM role asks several characters for at once (plan
 * documentation/20261229_plan_fight_field.md, asking for rolls) and what came
 * back: the request says whether it still waits, the dice stream how it was
 * rolled. The Difficulty Class goes nowhere; it is kept with the list in this
 * tab, which holds ids and numbers only.
 */
import { parseConditions, type StreamRoll } from '../campaign/rollStream';
import type { CheckEntry } from '../encounters/checks';
import type { RollAsk } from './requests';
import { ABILITIES, SKILLS, type Condition } from '../srd/vocabulary';
import { hasOnly, isInt, isObject, isUuid } from '../validate';

export const DC_MIN = 1;
export const DC_MAX = 40;
/** Lists that stay in view; older ones go */
export const ASKED_MAX = 5;
/** A list from an earlier evening says nothing any more */
const KEEP_MS = 6 * 60 * 60 * 1000;
/** Characters asked at once */
const PEOPLE_MAX = 40;

/** What came back, as the tab keeps it: the roll leaves the stream after fifty others */
export type KeptAnswer =
  | { kind: 'rolled'; total: number }
  /** Conditions fail the save by themselves */
  | { kind: 'fails'; conditions: Condition[] }
  | { kind: 'declined' };

export interface AskedPerson {
  characterId: string;
  requestId: string;
  /** When the server stored the request, in ms */
  at: number;
  answer?: KeptAnswer;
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
  | Exclude<KeptAnswer, { kind: 'rolled' }>
  /** The request is gone and nothing says why */
  | { kind: 'none' };

const CHECK_KEYS: ReadonlySet<string> = new Set([...SKILLS.map((skill) => `skill:${skill}`), ...ABILITIES.flatMap((ability) => [`check:${ability}`, `save:${ability}`])]);

/** The roll as the sheet of the asked character makes it; null where its value is not known */
export const askOf = (entry: CheckEntry, label: string): RollAsk | null => (entry.modifier === null ? null : { type: 'd20', kind: entry.kind, label, modifier: entry.modifier, ability: entry.ability, ...(entry.skill ? { skill: entry.skill } : {}) });

/**
 * What came of one asked roll. Only messages that name the request count, so
 * neither an own roll meanwhile nor a later one is taken for the answer; the
 * last of them counts, so a repeated d20 replaces the first.
 */
export function answerIn(requestId: string, ownerId: string, rolls: readonly StreamRoll[]): KeptAnswer | null {
  let last: StreamRoll | null = null;
  for (const roll of rolls) if (roll.ask === requestId && roll.senderId === ownerId && (!last || Date.parse(roll.createdAt) >= Date.parse(last.createdAt))) last = roll;
  if (!last) return null;
  if (last.occasion.kind === 'unrolled') return last.occasion.fails ? { kind: 'fails', conditions: last.occasion.fails } : { kind: 'declined' };
  return last.total === undefined ? null : { kind: 'rolled', total: last.total };
}

export const shownAnswer = (answer: KeptAnswer, dc: number | null): AskAnswer => (answer.kind === 'rolled' ? { ...answer, made: dc === null ? null : answer.total >= dc } : answer);

/** The list with the answers that came; the same list when none did */
export function withAnswers(list: readonly AskedCheck[], find: (person: AskedPerson) => KeptAnswer | null): readonly AskedCheck[] {
  let changed = false;
  const next = list.map((asked) => ({
    ...asked,
    people: asked.people.map((person) => {
      const answer = find(person);
      if (!answer || JSON.stringify(answer) === JSON.stringify(person.answer)) return person;
      changed = true;
      return { ...person, answer };
    }),
  }));
  return changed ? next : list;
}

function parseAnswer(value: unknown): KeptAnswer | null {
  if (!isObject(value)) return null;
  if (value.kind === 'declined') return hasOnly(value, ['kind']) ? { kind: 'declined' } : null;
  if (value.kind === 'rolled') return hasOnly(value, ['kind', 'total']) && isInt(value.total, -10_000, 10_000) ? { kind: 'rolled', total: value.total } : null;
  const conditions = value.kind === 'fails' && hasOnly(value, ['kind', 'conditions']) ? parseConditions(value.conditions) : null;
  return conditions && { kind: 'fails', conditions };
}

function parsePerson(value: unknown): AskedPerson | null {
  if (!isObject(value) || !hasOnly(value, ['characterId', 'requestId', 'at', 'answer'])) return null;
  const { characterId, requestId, at } = value;
  const answer = value.answer === undefined ? undefined : parseAnswer(value.answer);
  return answer !== null && isUuid(characterId) && isUuid(requestId) && isInt(at, 0, Number.MAX_SAFE_INTEGER) ? { characterId, requestId, at, ...(answer ? { answer } : {}) } : null;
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
