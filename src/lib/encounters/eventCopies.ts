/**
 * Copies of fight events for members who joined after a key change
 * (20261226130000_encounter_event_copies.sql). After somebody left, events
 * from before stay under the old key, which newcomers never get. The browser
 * of a DM role seals them again under the current key (`copyOldEvents`);
 * whoever lacks the old key reads the copies (`openCopies`), everyone else
 * the events themselves.
 *
 * A copy is trusted less than its event: number, author, time and scope always
 * come from the event, and nothing is booked from a copy (`readsWhole`,
 * `booksFor` in pastFights.ts).
 */
import { arr, int, looseObject, nullable, obj, oneOf, str, type Parser } from '../api/wire';
import { fetchWire } from '../api/client';
import { ensureCampaignKeys, loadOlderCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { decryptCampaignMessage, encryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { freeTurn } from '../crypto/turns';
import type { EncounterEnvelope } from './client';
import { COPIES_PER_REQUEST, COPY_BYTES_MAX } from './copyLimits';
import { parseEventBody, type EncounterEvent, type EventScope } from './events';

export class CopyError extends Error {
  constructor(readonly status: number) {
    super(`copies: ${status}`);
    this.name = 'CopyError';
  }
}

export const requestCopies = <T>(campaignId: string, init: RequestInit | undefined, parser: Parser<T>, params = ''): Promise<T> =>
  fetchWire(`/api/campaigns/${campaignId}/encounter-copies${params}`, init, parser, (status) => new CopyError(status), { requireSuccess: true });

const scopeWire = oneOf(['all', 'gm'] as const);
const parseCopies = looseObject({ latest: nullable(str), copies: nullable(arr(obj({ seq: int, keyVersion: int, iv: nullable(str), ciphertext: nullable(str) }))) });
const parseOld = looseObject({ events: arr(obj({ encounterId: str, seq: int, scope: scopeWire, keyVersion: int, currentVersion: int, iv: str, ciphertext: str })) });

/** The key of a scope and version, if the reader holds it */
export type EventKeys = (scope: EventScope, version: number) => Uint8Array | null;

/** What a page knows of the copies of a fight, so it doesn't load all of them again with every signal */
export interface SeenCopies {
  latest: string | null;
  /** The keys the reader held and the events that lacked one: with others the copies are read again */
  asked: string;
  /** Some events have no copy yet, and nothing speaks against the others */
  preparing: boolean;
}

export type CopiesResult = { read: null; seen: SeenCopies } | { read: { events: EncounterEvent[]; damaged: number }; seen: null };

/**
 * Reads the copies of the events the reader lacks the key of. All or nothing:
 * a fight with a gap looks different from what it is. An event counts as
 * damaged when a DM role found it can't be opened, or when its copy doesn't
 * parse, exactly as the event itself would. Two copies that say different
 * things are never guessed between; the fight then stays known in part.
 */
export async function openCopies(campaignId: string, encounterId: string, locked: readonly EncounterEnvelope[], known: SeenCopies | null, asked: string, keysFor: (items: readonly Pick<EncounterEnvelope, 'scope' | 'keyVersion'>[]) => Promise<EventKeys>): Promise<CopiesResult> {
  const before = known?.asked === asked ? known : null;
  const answer = await requestCopies(campaignId, undefined, parseCopies, `?encounter=${encounterId}${before?.latest ? `&known=${before.latest}` : ''}`);
  if (answer.copies === null) return { read: null, seen: before ?? { latest: null, asked, preparing: false } };
  const bySeq = Map.groupBy(answer.copies, (copy) => copy.seq);
  const keyOf = await keysFor(locked.flatMap((item) => (bySeq.get(item.seq) ?? []).map((copy) => ({ scope: item.scope, keyVersion: copy.keyVersion }))));

  const events: EncounterEvent[] = [];
  let damaged = 0;
  let missing = 0;
  let unsure = false;
  for (const item of locked) {
    const copies = bySeq.get(item.seq) ?? [];
    const found = new Map<string, unknown>();
    let broken = false;
    let locks = 0;
    for (const { keyVersion, iv, ciphertext } of copies) {
      if (iv === null || ciphertext === null) continue;
      const key = keyOf(item.scope, keyVersion);
      if (!key) {
        locks++;
        continue;
      }
      try {
        const value = await decryptCampaignMessage(key, ciphertext, iv);
        found.set(JSON.stringify(value), value);
      } catch {
        broken = true;
      }
    }
    if (found.size > 1 || (found.size === 0 && broken)) {
      unsure = true;
      continue;
    }
    if (found.size === 0) {
      // Marked as impossible to open, and nobody else has managed to
      if (copies.length > locks) damaged++;
      else missing++;
      continue;
    }
    const [value] = found.values();
    const event = parseEventBody(value, item.scope);
    if (event) events.push({ seq: item.seq, authorId: item.authorId, scope: item.scope, createdAt: item.createdAt, event });
    else damaged++;
  }
  if (unsure || missing > 0) return { read: null, seen: { latest: answer.latest, asked, preparing: !unsure } };
  return { read: { events, damaged }, seen: null };
}

/** `openCopies` with the keys this reader holds; `eventKeys` finds those of one version */
export async function copiesFor(
  campaignId: string,
  identity: Identity,
  encounterId: string,
  locked: readonly EncounterEnvelope[],
  known: SeenCopies | null,
  eventKeys: (campaignId: string, identity: Identity, keys: CampaignKeys, items: readonly Pick<EncounterEnvelope, 'scope' | 'keyVersion'>[]) => Promise<EventKeys>,
): Promise<CopiesResult> {
  const keys = await ensureCampaignKeys(campaignId, identity);
  const asked = [keys.keys.campaign?.version ?? 0, keys.keys.dm?.version ?? 0, locked.length, locked.at(-1)?.seq ?? 0].join(':');
  return openCopies(campaignId, encounterId, locked, known, asked, (items) => eventKeys(campaignId, identity, keys, items));
}

type OldEvent = Pick<ReturnType<typeof parseOld>['events'][number], 'seq' | 'iv' | 'ciphertext'>;
interface Copy {
  seq: number;
  iv: string | null;
  ciphertext: string | null;
}

export const storeCopies = (campaignId: string, encounterId: string, scope: EventScope, keyVersion: number, copies: readonly Copy[]) =>
  requestCopies(campaignId, { method: 'POST', body: JSON.stringify({ encounterId, scope, keyVersion, copies }) }, looseObject({ stored: int }));

/** Characters of ciphertext in one request; the route reads at most 256 KB */
const REQUEST_CHARS = 180_000;

/** Seals an event again, unchanged and unjudged: the reader's own parser decides, as it would with the event */
export async function copyOf(event: OldEvent, from: Uint8Array, to: Uint8Array): Promise<Copy> {
  try {
    const value = await decryptCampaignMessage(from, event.ciphertext, event.iv);
    const { iv, ciphertext } = await encryptCampaignMessage(to, value as object);
    if ((ciphertext.length / 4) * 3 <= COPY_BYTES_MAX + 2) return { seq: event.seq, iv, ciphertext };
  } catch {
    // Falls through: nobody has to wait for an event that can't be opened
  }
  return { seq: event.seq, iv: null, ciphertext: null };
}

/**
 * DM roles: copies every event of open fights that stands under an older key.
 * Opens only the events themselves, never another copy, and leaves out those
 * it holds no key of; another DM role may. Returns how many were copied.
 * Throws `CopyError`; whatever was stored until then stays.
 */
export async function copyOldEvents(campaignId: string, { keys }: Pick<CampaignKeys, 'keys'>, identity: Identity): Promise<number> {
  let copied = 0;
  let place = '';
  for (;;) {
    const { events } = await requestCopies(campaignId, undefined, parseOld, `?old=1${place}`);
    const last = events.at(-1);
    if (!last) return copied;
    const older = await loadOlderCampaignKeys(campaignId, identity);
    // One request per fight and scope: the scope decides about the key
    for (const group of Map.groupBy(events, (item) => `${item.encounterId}:${item.scope}`).values()) {
      const { encounterId, scope, currentVersion } = group[0]!;
      const kind = scope === 'all' ? 'campaign' : 'dm';
      const current = keys[kind];
      // Another key change meanwhile: the next run has the new key
      if (current?.version !== currentVersion) continue;
      const send = async (copies: Copy[]) => {
        await storeCopies(campaignId, encounterId, scope, currentVersion, copies);
        copied += copies.length;
      };
      let batch: Copy[] = [];
      let size = 0;
      for (const event of group) {
        const key = older.get(`${kind}:${event.keyVersion}`);
        if (!key) continue;
        await freeTurn();
        const copy = await copyOf(event, key, current.key);
        if (size + (copy.ciphertext?.length ?? 0) > REQUEST_CHARS) {
          await send(batch);
          batch = [];
          size = 0;
        }
        batch.push(copy);
        size += copy.ciphertext?.length ?? 0;
      }
      if (batch.length > 0) await send(batch);
    }
    if (events.length < COPIES_PER_REQUEST) return copied;
    place = `&fight=${last.encounterId}&after=${last.seq}`;
  }
}
