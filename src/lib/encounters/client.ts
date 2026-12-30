/**
 * Browser side of running encounters (phase P5d): loading the running
 * encounter and opening its events; sending them, starting and ending stand in
 * sending.ts and the history in pastFights.ts, which pages that only show a
 * fight never load. Scope
 * 'all' events use the campaign key, scope 'gm' events the DM key. Events
 * already opened on this page are kept (openedFights.ts); a load asks for the
 * later ones only. Events from before a key change the reader never got are
 * read from the copies DM roles leave (eventCopies.ts).
 */
import { runningFightPath } from '../campaign/paths';
import { decryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { freeTurn } from '../crypto/turns';
import { ensureCampaignKeys, loadOlderCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { parseEventBody, type DmEvent, type EncounterEvent, type EventScope, type PublicEvent } from './events';
import { lastShownFight, openedFight, rememberFight, rememberShownFight, type OpenedFight } from './openedFights';
import type { EventKeys } from './eventCopies';
import type { Authority } from './state';
import { statusTone } from '../ui/serverMessage';
import { fetchWire } from '../api/client';
import { arr, int, looseObject, nullable, obj, oneOf, record, str, type Parser } from '../api/wire';

export interface RunningEncounter {
  id: string;
  startedAt: string;
  startedBy: string | null;
}

/** The encounter that ended last, shown on the end screen (plan G7) */
export interface EndedEncounter extends RunningEncounter {
  endedAt: string;
}

/** A paused encounter (plan 20261221_plan_next_stage/02, phase 4) */
export interface PausedEncounter {
  id: string;
  startedAt: string;
  pausedAt: string;
}

/** The latest distribution of the loot of an ended encounter; only DM roles learn of it */
export interface LootHandedOut {
  distributionId: string;
  at: string;
}

/** An ended encounter one of the reader's own characters hasn't taken over yet (plan 20261221_plan_next_stage/02, phase 3) */
export interface UnbookedEncounter {
  id: string;
  characterId: string;
  startedAt: string;
  endedAt: string;
  /** The fight's last event number: what the owner's browser confirms */
  lastSeq: number;
}

/** An unbooked encounter with its events */
export interface UnbookedFight extends UnbookedEncounter {
  loaded: LoadedEncounter;
}

/** A paused encounter with its events */
export interface PausedFight extends PausedEncounter {
  loaded: LoadedEncounter;
}

/** A pause as the server sends it */
export interface PauseWire {
  seq: number;
  pausedAt: string;
  resumedAt: string | null;
  dmIds: string[];
  owners: Record<string, string>;
}

export interface EncounterEnvelope {
  seq: number;
  authorId: string | null;
  scope: EventScope;
  keyVersion: number;
  iv: string;
  ciphertext: string;
  createdAt: string;
}

export interface LoadedEncounter {
  encounter: RunningEncounter | null;
  /** Without a running encounter: the one that ended last; `events` are its events */
  ended: EndedEncounter | null;
  /** DM roles: the latest distribution of its loot; null while nothing was handed out */
  loot: LootHandedOut | null;
  /** DM roles: when one of them skipped handing it out; null otherwise */
  lootSkipped: string | null;
  /** Every paused encounter of the campaign, the latest first */
  paused: PausedEncounter[];
  /** Ended encounters the reader's own characters haven't taken over, the one that ended first at the front */
  unbooked: UnbookedEncounter[];
  events: readonly EncounterEvent[];
  authority: Authority;
  /** Events the reader holds no key for or that don't parse */
  unreadable: number;
  /** Those of them that only lack their key; see `readsWhole` */
  locked: number;
  /** Those of `locked` that everyone in the campaign may read; see `readsCourse` */
  lockedPublic: number;
  /** Events read from a copy; missing or empty for everyone who holds every key. See `readsWhole` and `booksFor` */
  copied?: ReadonlySet<number>;
  /** DM roles' browsers are still copying what is locked here */
  preparing?: boolean;
}

/**
 * Whether this browser reads the whole fight, from the events themselves or
 * from copies. Damaged events don't count, nobody can read them.
 */
export const readsAll = ({ locked }: Pick<LoadedEncounter, 'locked'>): boolean => locked === 0;

/**
 * Whether this browser holds every key of the fight. Without one it knows a
 * part of what happened not at all or only from the copy a DM role made, so it
 * does nothing on its own for that fight that is stored elsewhere: no booking,
 * confirmation, hand-over or fight report. Opens by itself once the key is
 * there.
 */
export const readsWhole = (loaded: Pick<LoadedEncounter, 'locked' | 'copied'>): boolean => readsAll(loaded) && !loaded.copied?.size;

/**
 * Whether this browser knows the course of the fight: turns, rounds and
 * initiative are public events. Without some of them a running fight looks as
 * if it had not begun, and what starts it would set everyone back.
 */
export const readsCourse = ({ lockedPublic }: Pick<LoadedEncounter, 'lockedPublic'>): boolean => lockedPublic === 0;

export class EncounterError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The server's localized text, when it sent one */
    readonly shown: string | null = null,
  ) {
    super(message);
    this.name = 'EncounterError';
  }
}

/** What to tell the member: the server's text (paused, another fight runs, ...) or `fallback` */
export const encounterErrorText = (err: unknown, fallback: string): string => (err instanceof EncounterError && err.shown ? err.shown : fallback);

/** How to show it: only a failure nobody expects is red and offers "Report bug" (Toaster.astro) */
export const encounterErrorTone = (err: unknown): 'warning' | 'danger' => (err instanceof EncounterError && err.shown ? statusTone(err.status) : 'danger');

const url = (campaignId: string, query = '') => `${runningFightPath(campaignId)}${query}`;

export const request = <T>(campaignId: string, init: RequestInit | undefined, parser: Parser<T>, query = ''): Promise<T> =>
  fetchWire(url(campaignId, query), init, parser, (status, message) => new EncounterError(status, message ?? 'request failed', message ?? null), { requireSuccess: true });

/** An answer nobody needs more of */
export const done = looseObject({});

const parseEnvelope: Parser<EncounterEnvelope> = obj({ seq: int, authorId: nullable(str), scope: oneOf(['all', 'gm'] as const), keyVersion: int, iv: str, ciphertext: str, createdAt: str });

export const parseLoaded = looseObject({
  encounter: nullable(obj({ id: str, startedAt: str, startedBy: nullable(str) })),
  ended: nullable(obj({ id: str, startedAt: str, startedBy: nullable(str), endedAt: str })),
  paused: arr(obj({ id: str, startedAt: str, pausedAt: str })),
  unbooked: arr(obj({ id: str, characterId: str, startedAt: str, endedAt: str, lastSeq: int })),
  pauses: arr(obj({ seq: int, pausedAt: str, resumedAt: nullable(str), dmIds: arr(str), owners: record(str) })),
  events: arr(parseEnvelope),
  dmIds: arr(str),
  owners: record(str),
}, { after: int, loot: nullable(obj({ distributionId: str, at: str })), lootSkipped: nullable(str) });

/** The running fight's id, readable without the vault */
export async function fetchRunningId(campaignId: string): Promise<string | null> {
  return (await request(campaignId, undefined, parseLoaded)).encounter?.id ?? null;
}

/** The key an event was sealed with: the current one, or an older version from before a key change */
async function eventKeys(campaignId: string, identity: Identity, keys: CampaignKeys, envelopes: readonly Pick<EncounterEnvelope, 'scope' | 'keyVersion'>[]): Promise<EventKeys> {
  const current = (scope: EventScope) => (scope === 'all' ? keys.keys.campaign : keys.keys.dm);
  const outdated = envelopes.some((item) => (current(item.scope)?.version ?? item.keyVersion) !== item.keyVersion);
  const older = outdated ? await loadOlderCampaignKeys(campaignId, identity) : null;
  return (scope, version) => {
    const key = current(scope);
    return key?.version === version ? key.key : (older?.get(`${scope === 'all' ? 'campaign' : 'dm'}:${version}`) ?? null);
  };
}

type LoadedWire = ReturnType<typeof parseLoaded>;

/** The authority of an answer; the known one while nothing in it changed, so derived states stay valid */
function authorityOf(body: LoadedWire, known: OpenedFight | null): { authority: Authority; authorityText: string } {
  const authorityText = JSON.stringify([body.dmIds, body.owners, body.pauses]);
  if (known?.authorityText === authorityText) return { authority: known.authority, authorityText };
  const authority: Authority = { dmIds: new Set(body.dmIds), owners: new Map(Object.entries(body.owners)) };
  if (body.pauses.length > 0) authority.pauses = body.pauses.map((item) => ({ ...item, dmIds: new Set(item.dmIds), owners: new Map(Object.entries(item.owners)) }));
  return { authority, authorityText };
}

/** Opens the envelopes; those without a key stay `locked`, a later key may open them */
async function openEvents(campaignId: string, identity: Identity, envelopes: readonly EncounterEnvelope[]): Promise<{ events: EncounterEvent[]; locked: EncounterEnvelope[]; damaged: number }> {
  const events: EncounterEvent[] = [];
  const locked: EncounterEnvelope[] = [];
  let damaged = 0;
  if (envelopes.length === 0) return { events, locked, damaged };
  const keyOf = await eventKeys(campaignId, identity, await ensureCampaignKeys(campaignId, identity), envelopes);
  for (const envelope of envelopes) {
    const key = keyOf(envelope.scope, envelope.keyVersion);
    if (!key) {
      locked.push(envelope);
      continue;
    }
    try {
      const event = parseEventBody(await decryptCampaignMessage(key, envelope.ciphertext, envelope.iv), envelope.scope);
      if (event) events.push({ seq: envelope.seq, authorId: envelope.authorId, scope: envelope.scope, createdAt: envelope.createdAt, event });
      else damaged++;
    } catch {
      damaged++;
    }
  }
  return { events, locked, damaged };
}

/** What the copies say about locked events. A failure leaves them locked; the next load asks again */
async function readCopies(campaignId: string, identity: Identity, encounterId: string, locked: readonly EncounterEnvelope[], known: OpenedFight['copies']) {
  try {
    const { copiesFor } = await import('./eventCopies');
    return await copiesFor(campaignId, identity, encounterId, locked, known ?? null, eventKeys);
  } catch (err) {
    console.error('[encounters] Reading copies of events failed:', err);
    return null;
  }
}

/** The running fight (or the one that ended last), or with `encounterId` that paused or ended one */
export async function loadRunningEncounter(campaignId: string, identity: Identity, encounterId?: string): Promise<LoadedEncounter> {
  const reader = identity.userId;
  const ask = (known: { id: string; after: number } | null) => {
    const params = new URLSearchParams({ ...(encounterId ? { encounter: encounterId } : {}), ...(known ? { known: known.id, after: String(known.after) } : {}) }).toString();
    return request(campaignId, undefined, parseLoaded, params && `?${params}`);
  };
  const expected = encounterId ?? lastShownFight(reader, campaignId);
  let known = expected ? openedFight(reader, expected) : null;
  let body = await ask(expected && known && known.lastSeq > 0 ? { id: expected, after: known.lastSeq } : null);
  // Another fight, or a server that sends everything
  if (!body.after) known = null;
  // DM roles read more events than players, also earlier ones
  if (known && known.asDm !== body.dmIds.includes(reader)) {
    known = null;
    body = await ask(null);
  }
  const shown = encounterId ?? body.encounter?.id ?? body.ended?.id ?? null;
  const { authority, authorityText } = authorityOf(body, known);
  const around = { encounter: body.encounter, ended: body.encounter ? null : body.ended, loot: body.loot ?? null, lootSkipped: body.lootSkipped ?? null, paused: body.paused, unbooked: body.unbooked, authority };
  if (!shown) return { ...around, events: [], unreadable: 0, locked: 0, lockedPublic: 0 };

  const base = known ?? { events: [], lastSeq: 0, locked: [], damaged: 0 };
  const arrived = body.events.filter((item) => item.seq > base.lastSeq);
  const opened = await openEvents(campaignId, identity, [...base.locked, ...arrived]);
  // A late key may open earlier events, so the order is restored
  const copies = opened.locked.length > 0 ? await readCopies(campaignId, identity, shown, opened.locked, known?.copies) : null;
  const found = [...opened.events, ...(copies?.read?.events ?? [])];
  const events = found.length === 0 ? base.events : [...base.events, ...found].sort((a, b) => a.seq - b.seq);
  const locked = copies?.read ? [] : opened.locked;
  const damaged = base.damaged + opened.damaged + (copies?.read?.damaged ?? 0);
  const copied = copies?.read ? new Set([...(known?.copied ?? []), ...copies.read.events.map((item) => item.seq)]) : known?.copied;
  rememberFight(reader, shown, {
    events,
    lastSeq: arrived.at(-1)?.seq ?? base.lastSeq,
    locked,
    damaged,
    asDm: body.dmIds.includes(reader),
    authority,
    authorityText,
    ...(copied ? { copied } : {}),
    ...(copies?.seen ? { copies: copies.seen } : {}),
  });
  if (!encounterId) rememberShownFight(reader, campaignId, shown);
  // Opening a whole fight and drawing it are two steps for the page
  await freeTurn();
  return {
    ...around,
    events,
    unreadable: damaged + locked.length,
    locked: locked.length,
    lockedPublic: locked.filter((item) => item.scope === 'all').length,
    ...(copied ? { copied } : {}),
    ...(copies?.seen?.preparing ? { preparing: true } : {}),
  };
}

/** This browser can read and seal what only DM roles see; a key that hasn't arrived is missing from the record */
export const holdsDmKey = ({ keys }: Pick<CampaignKeys, 'keys'>): boolean => keys.dm !== undefined;

export type OutgoingEvent = { scope: 'all'; event: PublicEvent } | { scope: 'gm'; event: DmEvent };
