/**
 * Live writes into planning entries (plan 20261215_plan_claude_mcp_server.md,
 * D7). Before the assistant extends a stored entry, it joins the entry's
 * live channel for a moment like another editor: it says `hello` and waits
 * for the shared document. When editors have the entry open, the addition
 * goes to them as a sealed Yjs update, so their next save keeps it; the
 * caller stores the entry as well, for the case that they close without
 * saving. Nobody answering means nobody edits the entry live.
 *
 * Safety net: editors that are there but send no document, or a channel
 * that does not answer, stop the write (`LiveBusyError`,
 * `LiveUnavailableError`), so nothing is stored that an open editor would
 * save over. Packets are sealed with the key derived from the DM key, as in
 * the browser (`usePlanLive`); the server only relays ciphertext.
 */
import * as Y from 'yjs';
import { deriveLiveKey, newLiveSession, openLive, parseRelayedPacket, sealLive, type LivePacket, type LiveType } from '../../src/lib/planning/live';
import { appendBlocks } from '../../src/lib/planning/liveText';
import type { PlanDoc } from '../../src/lib/planning/doc';

/** How long the relay may take to say it listens */
const READY_MS = 5000;
/** How long editors may take to send the document after `hello` (the browser waits 700 ms) */
const SYNC_MS = 1500;
/** Updates that left an editor just before its document are taken along */
const SETTLE_MS = 150;

export class LiveBusyError extends Error {}
export class LiveUnavailableError extends Error {}

export type LiveOutcome = 'alone' | 'appended';

export interface LiveAppendInput {
  campaignId: string;
  entryId: string;
  dm: { key: Uint8Array; version: number };
  blocks: PlanDoc['content'];
  /** Waits; tests shorten them */
  timing?: { ready: number; sync: number; settle: number };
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
  const timing = input.timing ?? { ready: READY_MS, sync: SYNC_MS, settle: SETTLE_MS };
  const entry = input.entryId.toLowerCase();
  const url = `/api/campaigns/${input.campaignId}/planning-live`;
  const key = await deriveLiveKey(input.dm.key, input.campaignId, entry);
  const session = newLiveSession();
  const doc = new Y.Doc();
  const peers = new Set<string>();
  let synced = false;
  let ready = false;
  const abort = new AbortController();

  const post = async (packet: LivePacket) => {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet) });
    if (!response.ok) throw new LiveUnavailableError(`The live channel refused a packet (${response.status}).`);
  };
  const send = async (type: Exclude<LiveType, 'bye'>, bytes: Uint8Array) => post(await sealLive(key, entry, type, session, input.dm.version, bytes));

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
      return;
    }
    if (packet.v !== input.dm.version) return;
    const bytes = await openLive(key, packet);
    if (!bytes) return;
    peers.add(packet.session);
    if (packet.type === 'sync' || packet.type === 'update') {
      Y.applyUpdate(doc, bytes);
      if (packet.type === 'sync') synced = true;
    }
  };

  try {
    const response = await fetch(`${url}?entry=${entry}`, { headers: { Accept: 'text/event-stream' }, signal: abort.signal }).catch(() => null);
    if (!response?.ok || !response.body) throw new LiveUnavailableError('The live channel of the planning is not available.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let chain: Promise<unknown> = Promise.resolve();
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
    })().catch(() => undefined);

    for (let waited = 0; !ready; waited += 50) {
      if (waited >= timing.ready) throw new LiveUnavailableError('The live channel of the planning did not answer.');
      await wait(50);
    }
    await send('hello', Y.encodeStateVector(doc));
    for (let waited = 0; !synced && waited < timing.sync; waited += 50) await wait(50);
    await wait(synced ? timing.settle : 0);
    await chain;
    if (!synced) {
      if (peers.size > 0) throw new LiveBusyError('The entry is open in a browser that did not share its text.');
      return 'alone';
    }
    await send('update', appendBlocks(doc, input.blocks));
    return 'appended';
  } finally {
    // Editors forget this session at once instead of after their timeout
    await post({ entry, type: 'bye', session, v: input.dm.version, iv: '', data: '' }).catch(() => undefined);
    abort.abort();
    doc.destroy();
  }
}
