/**
 * Live writes into planning entries (plan 20261215_plan_claude_mcp_server.md,
 * D7). Before the assistant extends a stored entry, it joins the entry's
 * live channel for a moment like another editor: it says `hello` and waits
 * for the shared document. When editors have the entry open, the addition
 * goes to them as a sealed Yjs update, so their next save keeps it; the
 * caller stores the entry as well, for the case that they close without
 * saving. Nobody answering means nobody edits the entry live.
 *
 * While it stores, the assistant holds the document like an editor: a
 * browser that opens the entry in that moment says `hello` and gets the
 * text with the addition as `sync` instead of seeding the old revision (it
 * waits for an answer before it seeds). Without editors, the assistant
 * seeds the stored revision itself (same fixed client id as the browsers,
 * so a joiner that seeded already merges instead of doubling) and appends.
 * It keeps answering for a moment after the store, then says `bye`.
 *
 * Like every editor it tells which stored version its text holds
 * (`src/lib/planning/livePresence.ts`): after the store the editors learn
 * the new one, so their next save is no conflict.
 *
 * Once the addition reached somebody it is stored in any case, also when the
 * channel ends; a second try would add it twice. Before that, everything
 * that goes wrong stops the write.
 *
 * Safety net: editors that are there but send no document, or a channel
 * that does not answer, stop the write (`LiveBusyError`,
 * `LiveUnavailableError`), so nothing is stored that an open editor would
 * save over. Packets are sealed with the key derived from the DM key, as in
 * the browser (`usePlanLive`); the server only relays ciphertext.
 */
import * as Y from 'yjs';
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { parsePresence, type LivePresence } from '../../src/lib/planning/livePresence';
import { planLive } from '../../src/lib/planning/live';
import { newLiveSession, parseRelayedPacket, type LivePacket, type LiveType } from '../../src/lib/realtime/live';
import { appendBlocks, seedDoc } from '../../src/lib/planning/liveText';
import type { PlanDoc } from '../../src/lib/planning/doc';

const FAILURES: Record<number, LiveFailure> = { 401: 'signed-out', 403: 'forbidden', 412: 'outdated', 429: 'too-many' };
const refused = (status: number): LiveUnavailableError => new LiveUnavailableError(FAILURES[status] ?? (status >= 500 ? 'server' : 'not-understood'), status);

/** How long the relay may take to say it listens */
const READY_MS = 5000;
/** How long editors may take to send the document after `hello` (the browser waits 700 ms) */
const SYNC_MS = 1500;
/** Updates that left an editor just before its document are taken along */
const SETTLE_MS = 150;
/** How long the assistant still answers joiners after the store */
const LINGER_MS = 2000;
/** A packet without an answer by then may or may not have arrived */
const POST_MS = 10_000;

/**
 * Why the assistant could not look or hand the addition over; each has its own
 * sentence for the user (`liveFailure`): the network, the server's own live
 * channel, a channel that opened but stayed silent or ended, a packet the
 * server does not understand, too many of them, a sign-in or role that ended,
 * and an entry somebody stored meanwhile.
 */
export type LiveFailure = 'unreachable' | 'server' | 'silent' | 'ended' | 'not-understood' | 'too-many' | 'outdated' | 'signed-out' | 'forbidden' | 'stored';

export class LiveBusyError extends Error {}
export class LiveUnavailableError extends Error {
  constructor(
    readonly reason: LiveFailure,
    /** What the server answered, for the user's report; null without an answer */
    readonly status: number | null = null,
  ) {
    super(`Live channel: ${reason}${status === null ? '' : ` (${status})`}`);
  }
}
/** The open editors have the addition, but it could not be stored */
export class LiveUnsavedError extends Error {}
/** Nobody knows whether the packet arrived */
class UnansweredError extends LiveUnavailableError {}

export type LiveOutcome = 'alone' | 'appended';

export interface LiveAppendInput {
  campaignId: string;
  entryId: string;
  dm: { key: Uint8Array; version: number };
  /** The stored version the addition builds on */
  revision: number;
  /** The stored text before the addition; seeds the document when nobody edits */
  stored: PlanDoc;
  blocks: PlanDoc['content'];
  /**
   * Stores the extended entry while the assistant holds the live document and
   * returns the new version. `shared`: editors already have the addition, so
   * a version stored in between is no reason to give up.
   */
  store: (shared: boolean) => Promise<number>;
  /** Waits; tests shorten them */
  timing?: { ready: number; sync: number; settle: number; linger: number };
}

/** Server-sent events of a response body, block by block */
export function eventsOf(chunk: string): { rest: string; events: { event: string; data: string }[] } {
  const blocks = chunk.split(/\r?\n\r?\n/);
  const rest = blocks.pop() ?? '';
  const events = blocks.flatMap((block) => {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    return data.length ? [{ event, data: data.join('\n') }] : [];
  });
  return { rest, events };
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function appendWhileLive(input: LiveAppendInput): Promise<LiveOutcome> {
  const timing = input.timing ?? { ready: READY_MS, sync: SYNC_MS, settle: SETTLE_MS, linger: LINGER_MS };
  const entry = input.entryId.toLowerCase();
  const url = `/api/campaigns/${input.campaignId}/planning-live`;
  const key = await planLive.deriveKey(input.dm.key, input.campaignId, entry);
  const session = newLiveSession();
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  /** The version the document was filled from; null while an editor did not tell it */
  let seed: number | null = null;
  /** The addition may be with an editor */
  let shared = false;
  /** Sessions that showed an editor (cursor, update) */
  const peers = new Set<string>();
  /** Sessions that sent text changes; a joiner that did holds a document of its own */
  const changed = new Set<string>();
  /**
   * Joiners waiting for the document: session and the state vector they
   * sent. A joiner also shows its cursor at once, so a `hello` marks a
   * browser opening the entry, not a silent editor.
   */
  const joiners = new Map<string, Uint8Array>();
  let holding = false;
  /** The newest stored version whose text the document holds */
  let held = 0;
  let synced = false;
  let ready = false;
  const abort = new AbortController();

  const post = async (packet: LivePacket) => {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet), signal: AbortSignal.timeout(POST_MS) }).catch(() => {
      throw new UnansweredError('unreachable');
    });
    if (!response.ok) throw refused(response.status);
  };
  const send = async (type: Exclude<LiveType, 'bye'>, bytes: Uint8Array) => post(await planLive.seal(key, entry, type, session, input.dm.version, bytes));

  /** A packet with the addition: refused means nobody has it, no answer means somebody may */
  const share = async (type: 'sync' | 'update', bytes: Uint8Array) => {
    try {
      await send(type, bytes);
      shared = true;
    } catch (err) {
      if (err instanceof UnansweredError) shared = true;
      else if (!shared) throw err;
    }
  };
  /** Tells the editors whose text follows, and which stored version it holds */
  const tell = async (saved: number) => {
    if (seed === null) return;
    awareness.setLocalState({ live: { session, seed, saved } satisfies LivePresence });
    await send('awareness', encodeAwarenessUpdate(awareness, [doc.clientID]));
  };
  const presenceOf = (from: string) => [...awareness.getStates().values()].map((state) => parsePresence(state.live)).find((other) => other?.session === from) ?? null;

  const receive = async (data: string) => {
    let value: unknown;
    try {
      value = JSON.parse(data);
    } catch {
      return;
    }
    const packet = parseRelayedPacket(value);
    if (!packet || packet.session === session || packet.entry !== entry) return;
    if (packet.type === 'bye') {
      peers.delete(packet.session);
      joiners.delete(packet.session);
      return;
    }
    if (packet.v !== input.dm.version) return;
    const bytes = await planLive.open(key, packet);
    if (!bytes) return;
    if (packet.type === 'hello') {
      if (holding) {
        await tell(held);
        await share('sync', Y.encodeStateAsUpdate(doc, bytes));
      } else joiners.set(packet.session, bytes);
      return;
    }
    peers.add(packet.session);
    if (packet.type === 'update') changed.add(packet.session);
    if (packet.type === 'awareness') applyAwarenessUpdate(awareness, bytes, 'remote');
    const theirs = presenceOf(packet.session);
    // Documents filled from different versions are never mixed
    if (theirs && seed !== null && theirs.seed !== seed) return;
    if (packet.type === 'sync' || packet.type === 'update') {
      Y.applyUpdate(doc, bytes);
      if (packet.type === 'sync') {
        synced = true;
        if (theirs) {
          seed = theirs.seed;
          held = Math.max(held, theirs.saved);
        }
      }
    }
  };

  try {
    const response = await fetch(`${url}?entry=${entry}`, { headers: { Accept: 'text/event-stream' }, signal: abort.signal }).catch(() => null);
    if (!response) throw new LiveUnavailableError('unreachable');
    if (!response.ok) throw refused(response.status);
    if (!response.body) throw new LiveUnavailableError('silent');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let chain: Promise<unknown> = Promise.resolve();
    let ended = false;
    void (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        const parsed = eventsOf(buffer + decoder.decode(value, { stream: true }));
        buffer = parsed.rest;
        for (const item of parsed.events) {
          if (item.event === 'ready') ready = true;
          else if (item.event === 'live') chain = chain.then(() => receive(item.data)).catch(() => undefined);
        }
      }
    })()
      .catch(() => undefined)
      .finally(() => (ended = true));

    for (let waited = 0; !ready; waited += 50) {
      if (waited >= timing.ready) throw new LiveUnavailableError(ended ? 'ended' : 'silent');
      await wait(50);
    }
    const silentPeers = () => [...peers].filter((peer) => !joiners.has(peer) || changed.has(peer));
    // A browser that came just before us is still waiting for its text and shows only its cursor; asked again, it shares it
    for (let round = 0; round < 2 && !synced && (round === 0 || silentPeers().length > 0); round += 1) {
      await send('hello', Y.encodeStateVector(doc));
      for (let waited = 0; !synced && waited < timing.sync; waited += 50) await wait(50);
      await wait(synced ? timing.settle : 0);
      await chain;
    }
    const silent = silentPeers();
    if (!synced && silent.length > 0) throw new LiveBusyError('The entry is open in a browser that did not share its text.');
    // Whoever opens the entry later would get no answer; nobody has the addition yet, so another try is safe
    const listening = () => {
      if (ended) throw new LiveUnavailableError('ended');
    };
    listening();
    if (synced) {
      if (held > input.revision) throw new LiveUnavailableError('stored');
      await tell(held);
      await share('update', appendBlocks(doc, input.blocks));
    } else {
      seed = held = input.revision;
      seedDoc(doc, input.stored);
      appendBlocks(doc, input.blocks);
    }
    // From here on every joiner gets the extended text; those that came during the wait first
    holding = true;
    if (joiners.size > 0) await tell(held).catch((err: unknown) => {
      if (!shared) throw err;
    });
    for (const vector of joiners.values()) await share('sync', Y.encodeStateAsUpdate(doc, vector));
    joiners.clear();
    if (!shared) listening();
    let stored: number;
    try {
      stored = await input.store(shared);
    } catch (err) {
      throw shared ? new LiveUnsavedError('The addition is in the open editors but could not be stored.') : err;
    }
    // Only when the document held what was replaced: otherwise the editors' next save has to be a conflict
    if (held === input.revision && stored === input.revision + 1) {
      held = stored;
      await tell(held).catch(() => undefined);
    }
    await wait(timing.linger);
    await chain;
    return synced ? 'appended' : 'alone';
  } finally {
    // Editors forget this session at once instead of after their timeout
    await post({ entry, type: 'bye', session, v: input.dm.version, iv: '', data: '' }).catch(() => undefined);
    abort.abort();
    awareness.destroy();
    doc.destroy();
  }
}
