/**
 * Who carries a document (plan 20261221_plan_next_stage/07, phase 3). Who can
 * read a paper is decided by the key grants alone, and the server knows only
 * people. Which of their characters has it, or that it lies in a party's
 * chest, stands encrypted in a row 'document_place'; every step writes a new
 * one, the newest counts. It is a claim of whoever took the step: it counts
 * only while it fits the people who hold the document.
 */
import type { WikiRecipients } from '../wiki/store';
import { hasOnly, isObject, isOneOf } from '../validate';

export const PLACE_STEPS = ['given', 'stored', 'taken', 'burnt'] as const;
export type PlaceStep = (typeof PLACE_STEPS)[number];

export interface DocumentPlacePayload {
  v: 1;
  /** campaign_content id of the outside */
  documentId: string;
  /** `c:<character>`, `p:<party>` for its chest, null once it is burnt */
  holder: string | null;
  step: PlaceStep;
  /** Where it was before; null when a Dungeon Master handed it out */
  from: string | null;
}

const HOLDER = /^[cp]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const isHolder = (value: unknown): value is string => typeof value === 'string' && HOLDER.test(value);
export const inChest = (holder: string | null | undefined): boolean => holder?.startsWith('p:') ?? false;

/** Step and holder must belong together: only what lies in a chest was stored, only what is gone was burnt */
const fits = (step: PlaceStep, holder: string | null): boolean => (step === 'burnt' ? holder === null : holder !== null && inChest(holder) === (step === 'stored'));

export function parseDocumentPlace(value: unknown): DocumentPlacePayload | null {
  if (!isObject(value) || value.v !== 1 || !hasOnly(value, ['v', 'documentId', 'holder', 'step', 'from'])) return null;
  const { documentId, holder, step, from } = value;
  if (typeof documentId !== 'string' || !ID.test(documentId) || !isOneOf(PLACE_STEPS, step)) return null;
  if ((holder !== null && !isHolder(holder)) || (from !== null && !isHolder(from)) || !fits(step, holder)) return null;
  return { v: 1, documentId, holder, step, from };
}

/** What moving a document from one place to another is called */
export const stepOf = (from: string | null, to: string | null): PlaceStep => (to === null ? 'burnt' : inChest(to) ? 'stored' : inChest(from) ? 'taken' : 'given');

type People = Pick<WikiRecipients, 'characters' | 'memberships'>;

export const ownerOf = (characterId: string, people: People): string | undefined => people.characters.find((entry) => entry.characterId === characterId)?.ownerId;

/** Players with an active character in a party */
export function partyPlayers(partyId: string, people: People): Set<string> {
  const inParty = new Set(people.memberships.filter((row) => row.partyId === partyId && row.status === 'active').map((row) => row.characterId));
  return new Set(people.characters.filter((entry) => inParty.has(entry.characterId)).map((entry) => entry.ownerId));
}

/** Whether a named holder can belong to these people: a character of theirs, or the chest of a party one of them is in */
export function belongsTo(holder: string, users: ReadonlySet<string>, people: People): boolean {
  const id = holder.slice(2);
  if (!inChest(holder)) return users.has(ownerOf(id, people) ?? '');
  return [...partyPlayers(id, people)].some((user) => users.has(user));
}

/** The holder a place names, as far as it fits the people who have the key; null when it doesn't */
export const claimedHolder = (place: DocumentPlacePayload | null | undefined, users: ReadonlySet<string>, people: People): string | null =>
  place?.holder && belongsTo(place.holder, users, people) ? place.holder : null;

/** Who took the last step, and when, as the server noted it */
export interface DocumentStep {
  documentId: string;
  by: string | null;
  at: string;
  /** Row 'document_place' the step stored; null after a Dungeon Master handed it out */
  placeId: string | null;
}

/**
 * Whether a row may say where a document is. Its writer chooses the document
 * it names, so a member could name one they no longer hold, and the page of a
 * Dungeon Master would hand it out again. A row of a member counts only for
 * the document the server noted it with. The other rows come from DM roles:
 * only theirs name a creator, whoever renews the key of a row later.
 */
export const countsAsPlace = (row: { id: string; record: { creatorId: string | null } }, step: Pick<DocumentStep, 'placeId'> | undefined): boolean => row.record.creatorId !== null || step?.placeId === row.id;

export interface MemberStep {
  step: PlaceStep;
  by: string | null;
  at: string;
  /** Where it was, when that fits the person who took the step */
  from: string | null;
  to: string | null;
}

/**
 * The last step when a member took it. The server says who and when; the row
 * they wrote may only add which of their characters it was, or which chest.
 */
export function memberStep(place: { id: string; payload: DocumentPlacePayload; record: { createdAt: string } } | null, step: DocumentStep | null, people: People): MemberStep | null {
  // A Dungeon Master who gave it later is noted in the same row, with a later time
  if (!place || !step || step.placeId !== place.id || Date.parse(place.record.createdAt) < Date.parse(step.at)) return null;
  const { from, holder } = place.payload;
  const by = new Set(step.by ? [step.by] : []);
  return { step: place.payload.step, by: step.by, at: step.at, from: from && belongsTo(from, by, people) ? from : null, to: holder };
}
