import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { appendWhileLive, eventsOf, LiveBusyError, LiveUnavailableError } from '../planLive';
import { deriveLiveKey, openLive, parseLivePacket, sealLive, type LivePacket } from '../../../src/lib/planning/live';
import { seedDoc } from '../../../src/lib/planning/liveText';
import type { PlanDoc } from '../../../src/lib/planning/doc';

const CAMPAIGN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const ENTRY = '01a27d81-6694-74d5-b222-a37b62703518';
const DM = { key: new Uint8Array(32).fill(7), version: 1 };
const FAST = { ready: 500, sync: 300, settle: 20, linger: 50 };
const initial = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start text.' }] }] } as PlanDoc;
const blocks = [{ type: 'paragraph', content: [{ type: 'text', text: 'From the assistant.' }] }] as PlanDoc['content'];

type Editor = 'none' | 'sharing' | 'silent' | 'late';

let stores = 0;
const store = async () => {
  stores += 1;
};

/**
 * A relay with one editor: `sharing` answers hello with its document, `silent` only shows its cursor.
 * `duringHello` runs while the assistant's first hello is under way: it listens by then and has not decided yet.
 */
function relay(editor: Editor, options: { down?: boolean; duringHello?: () => Promise<void> } = {}) {
  const sent: LivePacket[] = [];
  let hellos = 0;
  const editorDoc = new Y.Doc();
  seedDoc(editorDoc, initial);
  let push: (chunk: string) => void = () => undefined;
  const encoder = new TextEncoder();
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (options.down) return new Response('{}', { status: 503 });
    if (!init?.method) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          push = (chunk) => controller.enqueue(encoder.encode(chunk));
          push('retry: 3000\n\nevent: ready\ndata: {}\n\n');
        },
      });
      return new Response(body, { status: 200 });
    }
    expect(url).toContain(`/api/campaigns/${CAMPAIGN}/planning-live`);
    const packet = parseLivePacket(JSON.parse(String(init.body)));
    if (!packet) throw new Error('bad packet');
    sent.push(packet);
    if (packet.type === 'hello' && sent.length === 1) await options.duringHello?.();
    const key = await deriveLiveKey(DM.key, CAMPAIGN, ENTRY);
    if (packet.type === 'hello' && editor !== 'none') {
      const bytes = await openLive(key, packet);
      hellos += 1;
      // `late` is a browser still waiting for its own text at the first hello
      const answer = editor === 'sharing' || (editor === 'late' && hellos > 1) ? await sealLive(key, ENTRY, 'sync', '0123456789abcdef', DM.version, Y.encodeStateAsUpdate(editorDoc, bytes ?? undefined)) : await sealLive(key, ENTRY, 'awareness', '0123456789abcdef', DM.version, new Uint8Array([0]));
      push(`event: live\ndata: ${JSON.stringify({ ...answer, from: '5feeb93f-0f87-483b-b26f-67fa5a0112d1' })}\n\n`);
    }
    if (packet.type === 'update') Y.applyUpdate(editorDoc, (await openLive(key, packet)) ?? new Uint8Array());
    return new Response('{"success":true}', { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sent, editorDoc, push: (chunk: string) => push(chunk) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  stores = 0;
});

/** A browser that opens the entry: says hello on the relay and keeps what it is sent */
async function joiner(relayed: { push: (chunk: string) => void; sent: LivePacket[] }) {
  const key = await deriveLiveKey(DM.key, CAMPAIGN, ENTRY);
  const doc = new Y.Doc();
  const hello = await sealLive(key, ENTRY, 'hello', 'fedcba9876543210', DM.version, Y.encodeStateVector(doc));
  relayed.push(`event: live\ndata: ${JSON.stringify({ ...hello, from: '5feeb93f-0f87-483b-b26f-67fa5a0112d1' })}\n\n`);
  // Browsers show their cursor at once, before they hold a document
  const cursor = await sealLive(key, ENTRY, 'awareness', 'fedcba9876543210', DM.version, new Uint8Array([0]));
  relayed.push(`event: live\ndata: ${JSON.stringify({ ...cursor, from: '5feeb93f-0f87-483b-b26f-67fa5a0112d1' })}\n\n`);
  return {
    doc,
    async take() {
      for (const packet of relayed.sent.filter((item) => item.type === 'sync')) Y.applyUpdate(doc, (await openLive(key, packet)) ?? new Uint8Array());
    },
  };
}

describe('live writes into planning entries (D7)', () => {
  it('reads server-sent events across chunks', () => {
    const first = eventsOf('retry: 3000\n\nevent: ready\ndata: {}\n\nevent: live\ndata: {"a"');
    expect(first.events).toEqual([{ event: 'ready', data: '{}' }]);
    const second = eventsOf(`${first.rest}:1}\n\n: keep-alive\n\n`);
    expect(second.events).toEqual([{ event: 'live', data: '{"a":1}' }]);
  });

  it('hands the addition to an open editor', async () => {
    const { sent, editorDoc } = relay('sharing');
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, stored: initial, blocks, store, timing: FAST })).toBe('appended');
    expect(sent.map((packet) => packet.type)).toEqual(['hello', 'update', 'bye']);
    const text = editorDoc.getXmlFragment('default').toString();
    expect(text.indexOf('Start text.')).toBeLessThan(text.indexOf('From the assistant.'));
  });

  it('asks a browser that is still loading a second time and hands it the addition', async () => {
    const { sent, editorDoc } = relay('late');
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, stored: initial, blocks, store, timing: FAST })).toBe('appended');
    expect(sent.map((packet) => packet.type)).toEqual(['hello', 'hello', 'update', 'bye']);
    expect(editorDoc.getXmlFragment('default').toString()).toContain('From the assistant.');
  });

  it('stores alone when nobody edits the entry', async () => {
    const { sent } = relay('none');
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, stored: initial, blocks, store, timing: FAST })).toBe('alone');
    expect(sent.map((packet) => packet.type)).toEqual(['hello', 'bye']);
    expect(stores).toBe(1);
  });

  it('gives a browser that opens the entry during the write the extended text', async () => {
    const relayed = relay('none');
    let browser: Awaited<ReturnType<typeof joiner>> | null = null;
    const storeWhileJoining = async () => {
      browser = await joiner(relayed);
      await new Promise((resolve) => setTimeout(resolve, 20));
      stores += 1;
    };
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, stored: initial, blocks, store: storeWhileJoining, timing: FAST })).toBe('alone');
    expect(relayed.sent.map((packet) => packet.type)).toEqual(['hello', 'sync', 'bye']);
    await browser!.take();
    const text = browser!.doc.getXmlFragment('default').toString();
    expect(text.indexOf('Start text.')).toBeGreaterThan(-1);
    expect(text.indexOf('Start text.')).toBeLessThan(text.indexOf('From the assistant.'));
  });

  it('answers a browser that said hello while the assistant waited, and merges with its own seed', async () => {
    let early: Awaited<ReturnType<typeof joiner>> | null = null;
    // Tied to the assistant's own hello, not to who is faster: what comes before it listens is lost, as on the real relay
    const relayed: ReturnType<typeof relay> = relay('none', { duringHello: async () => void (early = await joiner(relayed)) });
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, stored: initial, blocks, store, timing: FAST })).toBe('alone');
    expect(relayed.sent.map((packet) => packet.type)).toEqual(['hello', 'sync', 'bye']);
    const browser = early!;
    // The browser gave up waiting and seeded the stored revision before the answer came
    seedDoc(browser.doc, initial);
    await browser.take();
    const text = browser.doc.getXmlFragment('default').toString();
    expect(text.split('Start text.').length).toBe(2);
    expect(text).toContain('From the assistant.');
  });

  it('stops when an editor is there but shares no text, or the channel is down', async () => {
    relay('silent');
    await expect(appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, stored: initial, blocks, store, timing: FAST })).rejects.toBeInstanceOf(LiveBusyError);
    expect(stores).toBe(0);
    relay('none', { down: true });
    await expect(appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, stored: initial, blocks, store, timing: FAST })).rejects.toBeInstanceOf(LiveUnavailableError);
  });
});
