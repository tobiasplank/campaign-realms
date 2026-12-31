/**
 * Several DM roles drawing at once (plan
 * 20261227_plan_map_drawing_together.md, section 3): what goes over the live
 * channel and when. Merging and saving stay as they are (merge.ts,
 * saving.ts); this only makes the others see a change before it is stored.
 *
 * Nothing here has to arrive. A change stays in the outbox until its packet
 * got through; whoever joins or comes back asks (`hello`) and gets what is
 * not stored yet, and loads the rest from the server. So a lost, doubled or
 * late packet costs time and never a change.
 *
 * Alone in a drawing nothing is sent but a `hello` now and then.
 */
import { packText, unpackText } from '../../crypto/packing';
import { isInt, isUuid, objectWith } from '../../validate';
import type { LiveType } from '../../realtime/live';
import { isFieldName } from './fields';
import { isWriter, parseEntries, type DrawingEntry } from './merge';
import type { CellPoint } from './outline';
import { parsePart, parsePoints, type DrawingPart } from './parts';
import type { FieldStamps } from './pending';
import type { DrawingSaver } from './saving';
import { parseSettings, type StampedSettings } from './settings';

/** Between two packets with changes */
export const UPDATE_EVERY_MS = 250;
/** Everyone says again that they are there */
export const RENEW_EVERY_MS = 5000;
/** Nothing heard for so long: they are gone. Browsers slow down pages nobody looks at. */
export const GONE_AFTER_MS = 35_000;
/** Without a sign of life what somebody holds is free again after this long, looked at every `RENEW_EVERY_MS`; nobody is ever shut out by a closed browser */
export const HOLD_FOR_MS = 12_000;
/** Alone, a change asks again at most this often whether somebody is there */
export const ASK_AGAIN_MS = 30_000;
const RETRY_WAITS_MS = [1000, 2000, 5000, 10_000, 30_000] as const;

/** One packet with changes: parts, and characters of them before packing */
const ENTRIES_MAX = 200;
const TEXT_MAX = 300_000;
/** Fields of one part with a counter; more than any part has */
const FIELDS_MAX = 200;
/** Unpacked content no honest packet reaches */
const UNPACKED_MAX = 4 * 1024 * 1024;

export interface SharedChanges {
  entries: DrawingEntry[];
  settings: StampedSettings | null;
  /** When the fields of the parts were changed, by part id (pending.ts) */
  stamps: ReadonlyMap<string, FieldStamps>;
}

export type SharedType = Exclude<LiveType, 'bye'>;

export const packShared = (value: object): Promise<Uint8Array> => packText(JSON.stringify(value));

/** The content of a packet, or null when it isn't one */
export async function unpackShared(bytes: Uint8Array): Promise<unknown> {
  try {
    const text = await unpackText(bytes, UNPACKED_MAX);
    return text === null ? null : JSON.parse(text);
  } catch {
    // Broken JSON
    return null;
  }
}

const sharedStamps = (id: string, { loaded, set }: FieldStamps) => ({ id, loaded, set: [...set].slice(-FIELDS_MAX).map(([field, { step, writer }]) => ({ field, step, writer })) });

/** No field can have changed later than the part it belongs to: a higher counter would win against every change that follows */
function parseStamps(value: unknown, entries: readonly DrawingEntry[]): Map<string, FieldStamps> | null {
  if (value === undefined) return new Map();
  if (!Array.isArray(value) || value.length > ENTRIES_MAX) return null;
  const steps = new Map(entries.map(({ id, step }) => [id, step]));
  const all = new Map<string, FieldStamps>();
  for (const one of value) {
    const raw = objectWith(one, ['id', 'loaded', 'set']);
    const latest = raw && isUuid(raw.id) ? steps.get(raw.id.toLowerCase()) : undefined;
    if (!raw || !isUuid(raw.id) || latest === undefined || !isInt(raw.loaded, 0, latest) || !Array.isArray(raw.set) || raw.set.length > FIELDS_MAX) return null;
    const set = new Map<string, { step: number; writer: string }>();
    for (const other of raw.set) {
      const mark = objectWith(other, ['field', 'step', 'writer']);
      if (!mark || !isFieldName(mark.field) || !isInt(mark.step, 1, latest) || !isWriter(mark.writer)) return null;
      set.set(mark.field, { step: mark.step, writer: mark.writer });
    }
    all.set(raw.id.toLowerCase(), { loaded: raw.loaded, set });
  }
  return all;
}

export function parseChanges(value: unknown): SharedChanges | null {
  const raw = objectWith(value, ['entries', 'settings', 'stamps']);
  const entries = raw && Array.isArray(raw.entries) && raw.entries.length <= ENTRIES_MAX ? parseEntries(raw.entries) : null;
  const stamps = entries && parseStamps(raw?.stamps, entries);
  if (!raw || !entries || !stamps) return null;
  if (raw.settings === undefined) return { entries, settings: null, stamps };
  const settings = parseSettings(raw.settings);
  return settings && { entries, settings, stamps };
}

/**
 * The part an editor has picked, so that two don't pull at the same one. A
 * help between people and no protection: merge.ts alone keeps the drawing
 * whole. Whoever picks it next has it, without asking, except while the one
 * before is changing something of it (`busy`).
 */
interface Hold {
  id: string;
  /** Whoever takes it over counts one further */
  turn: number;
  /** Is being changed right now: pulled at, typed in, set */
  busy?: true;
  /** While it is being pulled at */
  pull?: Pull;
}

/** How a part looks while somebody moves it (`by`, in cells) or changes its shape; only shown, never merged or stored */
export type Pull = { by: CellPoint } | { part: DrawingPart };

interface Presence {
  hold: Hold | null;
  finishing: boolean;
}

/**
 * Whether `one` has the part and not `other`, the same answer for both. Being
 * busy counts as much as one turn, so somebody who took it over before
 * hearing of that gives it back; two turns, as after a long silence, stay.
 */
function outranks(one: Hold, session: string, other: Hold, otherSession: string): boolean {
  const [mine, theirs] = [one, other].map(({ turn, busy }) => turn + (busy ? 1 : 0));
  if (mine !== theirs) return mine > theirs;
  return one.busy === other.busy ? session < otherSession : one.busy === true;
}

const TURN_MAX = 1_000_000;
/** Larger parts jump to their new shape once it is done */
const PULLED_MAX = 8000;
const NOTHING: Presence = { hold: null, finishing: false };

function parsePull(value: unknown, id: string): Pull | null {
  const raw = objectWith(value, ['by', 'part']);
  if (!raw || (raw.by === undefined) === (raw.part === undefined)) return null;
  if (raw.part !== undefined) {
    const part = parsePart(raw.part);
    return part?.id === id ? { part } : null;
  }
  const by = parsePoints([raw.by], 1);
  return by && { by: by[0] };
}

/** What `awareness` says; also `hello`, whose content is empty */
export function parsePresence(value: unknown): Presence | null {
  const raw = objectWith(value, ['hold', 'finishing']);
  if (!raw || (raw.finishing !== undefined && raw.finishing !== true)) return null;
  const finishing = raw.finishing === true;
  if (raw.hold === undefined) return { hold: null, finishing };
  const hold = objectWith(raw.hold, ['id', 'turn', 'busy', 'pull']);
  if (!hold || !isUuid(hold.id) || !isInt(hold.turn, 0, TURN_MAX) || (hold.busy !== undefined && hold.busy !== true)) return null;
  const held: Hold = { id: hold.id, turn: hold.turn, ...(hold.busy ? { busy: true } : {}) };
  if (hold.pull === undefined) return { hold: held, finishing };
  // Nobody pulls without being busy
  const pull = hold.busy ? parsePull(hold.pull, hold.id) : null;
  return pull && { hold: { ...held, pull }, finishing };
}

/** Another open editor of the same drawing */
export interface Peer {
  session: string;
  userId: string;
  /** The part it holds, unless this editor has it */
  holds: string | null;
  /** It is changing that part right now, so nobody else can take it */
  busy: boolean;
  finishing: boolean;
}

export interface TogetherState {
  peers: readonly Peer[];
  /** What the others do doesn't arrive at the moment, or they don't get what is drawn here */
  broken: boolean;
}

interface Options {
  /** The own one, as the others see it */
  session: string;
  saver: Pick<DrawingSaver, 'current' | 'hear' | 'adopt' | 'unsaved' | 'refresh' | 'stampsOf' | 'onCarried'>;
  /** False or an error when the packet didn't get through */
  send: (type: SharedType, content: object) => Promise<boolean>;
  onState: (state: TogetherState) => void;
  /** Somebody else has the part now that was held here */
  onLost?: (id: string, userId: string) => void;
  /** `pulled` says something else now */
  onPull?: () => void;
  now?: () => number;
  /** Runs `work` later and gives back how to call it off */
  later?: (work: () => void, ms: number) => () => void;
}

export interface Together {
  /** The line stands, for the first time or again */
  joined: () => void;
  lost: () => void;
  /** The page was left, and the browser may show it again: nothing goes out until `joined`, and nobody needs to be told */
  left: () => void;
  /** `content` as `unpackShared` gives it; null for `bye` */
  receive: (packet: { type: LiveType; session: string; from: string }, content: unknown) => void;
  /** Parts changed here, `null` for the settings */
  changed: (ids: Iterable<string | null>) => void;
  /** Holds a part, or nothing. Somebody else's comes over at once, unless they are changing it. */
  hold: (id: string | null) => void;
  /** Something of the held part is being typed or set, besides pulling at it */
  busy: (on: boolean) => void;
  finishing: (on: boolean) => void;
  /** How the held part looks while it is pulled at; null when it lies still again */
  pull: (pull: Pull | null) => void;
  /** What others pull at right now */
  pulled: () => ReadonlyMap<string, Pull>;
  close: () => void;
}

const byTimer = (work: () => void, ms: number): (() => void) => {
  const timer = setTimeout(work, ms);
  return () => clearTimeout(timer);
};

export function openTogether({ session: own, saver, send: post, onState, onLost, onPull, now = Date.now, later = byTimer }: Options): Together {
  const peers = new Map<string, Presence & { userId: string; at: number }>();
  let mine = NOTHING;
  let working = false;
  /** The highest turn others had, by part; also of those who fell silent */
  const turns = new Map<string, number>();
  /** Changed here and not sent yet; `null` for the settings */
  const outbox = new Set<string | null>();
  const due = { hello: false, awareness: false, pull: false };
  let line: 'joining' | 'open' | 'lost' = 'joining';
  let failures = 0;
  let sending = false;
  let askedAt = -Infinity;
  let sentAt = -Infinity;
  let pulledAt = -Infinity;
  let closed = false;
  let callOff = () => {};

  const tell = () => {
    // One lost packet is nothing to talk about
    if (!closed) onState({ peers: [...peers].map(([session, { userId, hold, finishing }]) => {
        const theirs = hold && hold.id !== mine.hold?.id ? hold : null;
        return { session, userId, holds: theirs?.id ?? null, busy: theirs?.busy === true, finishing };
      }), broken: line === 'lost' || failures > 1 });
  };

  const send = (type: SharedType, content: object): Promise<boolean> => post(type, content).catch(() => false);

  /** The next changes that fit into one packet, as they stand now */
  const nextChanges = (): { content: { entries: DrawingEntry[]; settings?: StampedSettings; stamps?: object[] }; ids: (string | null)[] } => {
    const { drawing, settings } = saver.current();
    const entries: DrawingEntry[] = [];
    const ids: (string | null)[] = [];
    const stamps: object[] = [];
    let length = 0;
    for (const id of outbox) {
      const entry = id === null ? null : drawing.get(id);
      if (entry) {
        const known = sharedStamps(entry.id, saver.stampsOf(entry));
        length += JSON.stringify([entry, known]).length;
        if (entries.length > 0 && (length > TEXT_MAX || entries.length >= ENTRIES_MAX)) break;
        entries.push(entry);
        // Without them a part counts as loaded with this state
        if (known.set.length > 0 || known.loaded !== entry.step) stamps.push(known);
      }
      ids.push(id);
    }
    return { content: { entries, ...(ids.includes(null) && settings ? { settings } : {}), ...(stamps.length > 0 ? { stamps } : {}) }, ids };
  };

  /** Sends one packet; false when none is due now */
  const sendOne = async (): Promise<boolean> => {
    if (due.hello) {
      due.hello = false;
      askedAt = now();
      const arrived = await send('hello', {});
      if (!arrived) due.hello = true;
      return arrived;
    }
    if (outbox.size > 0) {
      const before = saver.current();
      const { content, ids } = nextChanges();
      sentAt = now();
      if (!(await send('update', content))) return false;
      const after = saver.current();
      // Changed again meanwhile: goes out once more
      for (const id of ids) if (id === null ? before.settings === after.settings : before.drawing.get(id) === after.drawing.get(id)) outbox.delete(id);
      return true;
    }
    due.awareness = due.pull = false;
    pulledAt = now();
    const arrived = await send('awareness', { ...(mine.hold ? { hold: mine.hold } : {}), ...(mine.finishing ? { finishing: true } : {}) });
    if (!arrived) due.awareness = true;
    return arrived;
  };

  const run = async (): Promise<void> => {
    if (sending || closed || line !== 'open') return;
    if (outbox.size > 0 && peers.size === 0) {
      // Whoever comes later asks and gets everything that isn't stored
      outbox.clear();
      if (now() - askedAt >= ASK_AGAIN_MS) due.hello = true;
    }
    if (!due.hello && !due.awareness && !due.pull && outbox.size === 0) {
      // Nothing left that could show whether it works again
      const told = failures > 1;
      failures = 0;
      if (told) tell();
      return;
    }
    const last = due.hello ? null : outbox.size > 0 ? sentAt : due.awareness ? null : pulledAt;
    const early = last === null ? 0 : last + UPDATE_EVERY_MS - now();
    if (early > 0) return wait(early);
    sending = true;
    const arrived = await sendOne();
    sending = false;
    const before = failures;
    failures = arrived ? 0 : failures + 1;
    if (failures > 1 || before > 1) tell();
    if (arrived) return run();
    wait(RETRY_WAITS_MS[Math.min(failures, RETRY_WAITS_MS.length) - 1]);
  };
  function wait(ms: number): void {
    callOff();
    if (!closed) callOff = later(() => void run(), ms);
  }
  /** After a failure only the timer goes on, so that a refusing server isn't asked with every change */
  const go = () => {
    if (failures === 0) void run();
  };

  const present = (next: Presence) => {
    mine = next;
    // Alone nobody needs to know; whoever comes gets it as an answer
    if (peers.size > 0) due.awareness = true;
    tell();
    go();
  };
  /** Two picked the same part before they heard of each other, or it was taken over */
  const yieldTo = (session: string, userId: string, theirs: Hold | null) => {
    const { hold } = mine;
    if (!hold || theirs?.id !== hold.id) return;
    if (outranks(hold, own, theirs, session)) {
      // Kept only because of being busy: from now on by its turn as well
      if (theirs.turn >= hold.turn) present({ ...mine, hold: { ...hold, turn: Math.min(TURN_MAX, theirs.turn + 1) } });
      return;
    }
    working = false;
    present({ ...mine, hold: null });
    onLost?.(hold.id, userId);
  };

  const forget = (session: string) => {
    if (!peers.delete(session)) return;
    // Nobody else saves it now
    saver.adopt(session);
    tell();
    onPull?.();
  };
  let callOffRenew = later(renew, RENEW_EVERY_MS);
  function renew(): void {
    let freed = false;
    for (const [session, peer] of [...peers]) {
      if (now() - peer.at > GONE_AFTER_MS) forget(session);
      else if (now() - peer.at > HOLD_FOR_MS) {
        // They may never save it any more
        saver.adopt(session);
        if (!peer.hold && !peer.finishing) continue;
        // Waking up again it must not get back what somebody took meanwhile
        if (peer.hold) turns.set(peer.hold.id, peer.hold.turn + 1);
        Object.assign(peer, NOTHING);
        freed = true;
      }
    }
    if (freed) {
      tell();
      onPull?.();
    }
    if (peers.size > 0) due.awareness = true;
    go();
    callOffRenew = later(renew, RENEW_EVERY_MS);
  }

  const share = (ids: Iterable<string | null>) => {
    for (const id of ids) outbox.add(id);
    go();
  };
  const forgetCarried = saver.onCarried(share);

  return {
    joined: () => {
      line = 'open';
      failures = 0;
      due.hello = true;
      // They may have taken this editor for gone
      if (peers.size > 0) due.awareness = true;
      // What was stored while the line was broken; the others send the rest
      void saver.refresh();
      tell();
      go();
    },
    lost: () => {
      if (line === 'lost') return;
      line = 'lost';
      tell();
    },
    left: () => {
      line = 'joining';
    },
    receive: ({ type, session, from }, content) => {
      if (closed) return;
      if (type === 'bye') return forget(session);
      const shares = type === 'sync' || type === 'update';
      const [changes, presence] = [shares ? parseChanges(content) : null, shares ? null : parsePresence(content)];
      if (!changes && !presence) return;
      const before = peers.get(session);
      const known = before !== undefined;
      let after = presence ?? before ?? NOTHING;
      // Let go: what it became came along
      if (after.hold?.pull && changes?.entries.some(({ id }) => id === after.hold?.id)) after = { ...after, hold: { id: after.hold.id, turn: after.hold.turn } };
      if (after.hold) turns.set(after.hold.id, Math.max(after.hold.turn, turns.get(after.hold.id) ?? 0));
      peers.set(session, { userId: from, at: now(), hold: after.hold, finishing: after.finishing });
      if (!known || before.hold?.id !== after.hold?.id || before.hold?.busy !== after.hold?.busy || before.finishing !== after.finishing) tell();
      yieldTo(session, from, after.hold);
      if (changes) saver.hear(changes.entries, changes.settings, session, changes.stamps);
      if (before?.hold?.pull || after.hold?.pull) onPull?.();
      if (!known || type === 'hello') {
        // They may lack everything that isn't stored yet
        const { entries, settings } = saver.unsaved();
        for (const { id } of entries) outbox.add(id);
        if (settings) outbox.add(null);
        due.awareness = true;
        go();
      }
    },
    changed: share,
    hold: (id) => {
      if (mine.hold?.id === (id ?? undefined) || [...peers.values()].some(({ hold }) => hold !== null && hold.id === id && hold.busy)) return;
      working = false;
      present({ ...mine, hold: id === null ? null : { id, turn: Math.min(TURN_MAX, (turns.get(id) ?? -1) + 1) } });
    },
    busy: (on) => {
      const { hold } = mine;
      if (!hold || on === working) return;
      working = on;
      if (!hold.pull) present({ ...mine, hold: { id: hold.id, turn: hold.turn, ...(on ? { busy: true } : {}) } });
    },
    finishing: (on) => on !== mine.finishing && present({ ...mine, finishing: on }),
    pull: (pull) => {
      const { hold } = mine;
      const next = pull && 'part' in pull && JSON.stringify(pull.part).length > PULLED_MAX ? null : pull;
      const busy = pull !== null || working;
      if (!hold || (!next && !hold.pull && busy === (hold.busy === true))) return;
      mine = { ...mine, hold: { id: hold.id, turn: hold.turn, ...(busy ? { busy } : {}), ...(next ? { pull: next } : {}) } };
      if (peers.size === 0) return;
      // That it begins or ends is worth a packet at once
      if (busy === (hold.busy === true)) due.pull = true;
      else due.awareness = true;
      go();
    },
    pulled: () => new Map([...peers.values()].flatMap(({ hold }) => (hold?.pull && hold.id !== mine.hold?.id ? [[hold.id, hold.pull] as const] : []))),
    close: () => {
      closed = true;
      forgetCarried();
      callOff();
      callOffRenew();
    },
  };
}
