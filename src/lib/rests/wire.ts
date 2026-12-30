/**
 * Rests of the group as the API returns them (plan
 * 20261229_plan_shared_rest.md, api/campaigns/[id]/rests.ts), and its calls.
 * Contents are sealed (seal.ts); this file stays small, because every page
 * with an own character asks for waiting rests.
 */
import { fetchWire } from '../api/client';
import { arr, int, looseObject, nullable, obj, oneOf, str, type Parser } from '../api/wire';

export interface SealedPart {
  keyVersion: number;
  iv: string;
  ciphertext: string;
}

/** `added`: a DM role takes the character along; `out`: left out by one */
export const REST_PLACES = ['waiting', 'ready', 'added', 'out'] as const;
export type RestPlace = (typeof REST_PLACES)[number];

export interface StoredRestCharacter {
  characterId: string;
  place: RestPlace;
  gains: SealedPart | null;
  takenAt: string | null;
}

export interface StoredRest {
  id: string;
  createdBy: string | null;
  revision: number;
  /** Counts how often short became long or back: being ready belongs to one of them */
  terms: number;
  plan: SealedPart;
  /** Null while DM roles still prepare it */
  startedAt: string | null;
}

export interface StoredRestWithCharacters extends StoredRest {
  characters: StoredRestCharacter[];
}

export interface RestsAnswer {
  open: StoredRestWithCharacters | null;
  /** The one started last, while it is kept */
  last: StoredRestWithCharacters | null;
}

const sealedWire: Parser<SealedPart> = obj({ keyVersion: int, iv: str, ciphertext: str });
const REST = { id: str, createdBy: nullable(str), revision: int, terms: int, plan: sealedWire, startedAt: nullable(str) };
const restWire: Parser<StoredRestWithCharacters> = obj({ ...REST, characters: arr(obj({ characterId: str, place: oneOf(REST_PLACES), gains: nullable(sealedWire), takenAt: nullable(str) })) });

/** Somebody else changed the rest meanwhile: the newest state has to be loaded */
export class RestChanged extends Error {}

const url = (campaignId: string) => `/api/campaigns/${campaignId}/rests`;
const call = <T>(address: string, init: RequestInit | undefined, parser: Parser<T>): Promise<T> =>
  fetchWire(address, init, parser, (status, message) => (status === 409 ? new RestChanged(message ?? 'conflict') : new Error(message ?? `HTTP ${status}`)), { requireSuccess: true });

export const fetchRests = (campaignId: string): Promise<RestsAnswer> => call(url(campaignId), undefined, looseObject({ open: nullable(restWire), last: nullable(restWire) }));

/** Started rests this own character has not taken over, the oldest first */
export const fetchWaitingRests = async (campaignId: string, characterId: string): Promise<StoredRest[]> =>
  (await call(`${url(campaignId)}?character=${characterId}`, undefined, looseObject({ waiting: arr(obj(REST)) }))).waiting;

export type RestAction =
  | { action: 'open'; id: string; plan: SealedPart }
  | { action: 'revise'; id: string; revision: number; newTerms: boolean; plan: SealedPart }
  | { action: 'start'; id: string; revision: number }
  | { action: 'cancel'; id: string }
  | { action: 'place'; id: string; characterId: string; place: RestPlace; terms: number; gains: SealedPart | null }
  | { action: 'take'; ids: readonly string[]; characterId: string };

export async function sendRestAction(campaignId: string, action: RestAction): Promise<void> {
  await call(url(campaignId), { method: 'POST', body: JSON.stringify(action) }, looseObject({}));
}
