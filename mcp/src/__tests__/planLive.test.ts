import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { presences } from '../../../src/lib/planning/livePresence';
import { appendWhileLive, eventsOf, LiveBusyError, LiveUnavailableError, LiveUnsavedError } from '../planLive';
import { ContentRequestError } from '../../../src/lib/campaignContent/client';
import { SessionError } from '../session';
import { appendFailure, inTurn, liveFailure } from '../tools/planning';
import { planLive } from '../../../src/lib/planning/live';
import { parseLivePacket, type LivePacket } from '../../../src/lib/realtime/live';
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
  return 4;
};

/**
 * A relay with one editor: `sharing` answers hello with its document, `silent` only shows its cursor.
 * `duringHello` runs while the assistant's first hello is under way: it listens by then and has not decided yet.
 */
function relay(editor: Editor, options: { down?: boolean; duringHello?: () => Promise<void>; editorSaved?: number; endAfterAnswer?: boolean; answer?: (packet: LivePacket) => number | null } = {}) {
  const sent: LivePacket[] = [];
  let hellos = 0;
  const editorDoc = new Y.Doc();
  seedDoc(editorDoc, initial);
  let push: (chunk: string) => void = () => undefined;
  let end = () => undefined as void;
  const encoder = new TextEncoder();
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (options.down) return new Response('{}', { status: 503 });
    if (!init?.method) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          end = () => controller.close();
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
    const status = options.answer ? options.answer(packet) : 200;
    if (status !== null && status !== 200) return new Response('{}', { status });
    if (packet.type === 'hello' && sent.length === 1) await options.duringHello?.();
    const key = await planLive.deriveKey(DM.key, CAMPAIGN, ENTRY);
    if (packet.type === 'hello' && editor !== 'none') {
      const bytes = await planLive.open(key, packet);
      hellos += 1;
      if (options.editorSaved) {
        const awareness = new Awareness(editorDoc);
        awareness.setLocalState({ live: { session: '0123456789abcdef', seed: 2, saved: options.editorSaved } });
        const told = await planLive.seal(key, ENTRY, 'awareness', '0123456789abcdef', DM.version, encodeAwarenessUpdate(awareness, [editorDoc.clientID]));
        awareness.destroy();
        push(`event: live\ndata: ${JSON.stringify({ ...told, from: '5feeb93f-0f87-483b-b26f-67fa5a0112d1' })}\n\n`);
      }
      // `late` is a browser still waiting for its own text at the first hello
      const answer = editor === 'sharing' || (editor === 'late' && hellos > 1) ? await planLive.seal(key, ENTRY, 'sync', '0123456789abcdef', DM.version, Y.encodeStateAsUpdate(editorDoc, bytes ?? undefined)) : await planLive.seal(key, ENTRY, 'awareness', '0123456789abcdef', DM.version, new Uint8Array([0]));
      push(`event: live\ndata: ${JSON.stringify({ ...answer, from: '5feeb93f-0f87-483b-b26f-67fa5a0112d1' })}\n\n`);
    }
    if (packet.type === 'hello' && options.endAfterAnswer) end();
    if (packet.type === 'update') Y.applyUpdate(editorDoc, (await planLive.open(key, packet)) ?? new Uint8Array());
    if (status === null) throw new TypeError('fetch failed');
    return new Response('{"success":true}', { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sent, editorDoc, push: (chunk: string) => push(chunk), end: () => end() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  stores = 0;
});

/** A browser that opens the entry: says hello on the relay and keeps what it is sent */
async function joiner(relayed: { push: (chunk: string) => void; sent: LivePacket[] }) {
  const key = await planLive.deriveKey(DM.key, CAMPAIGN, ENTRY);
  const doc = new Y.Doc();
  const hello = await planLive.seal(key, ENTRY, 'hello', 'fedcba9876543210', DM.version, Y.encodeStateVector(doc));
  relayed.push(`event: live\ndata: ${JSON.stringify({ ...hello, from: '5feeb93f-0f87-483b-b26f-67fa5a0112d1' })}\n\n`);
  // Browsers show their cursor at once, before they hold a document
  const cursor = await planLive.seal(key, ENTRY, 'awareness', 'fedcba9876543210', DM.version, new Uint8Array([0]));
  relayed.push(`event: live\ndata: ${JSON.stringify({ ...cursor, from: '5feeb93f-0f87-483b-b26f-67fa5a0112d1' })}\n\n`);
  return {
    doc,
    async take() {
      for (const packet of relayed.sent.filter((item) => item.type === 'sync')) Y.applyUpdate(doc, (await planLive.open(key, packet)) ?? new Uint8Array());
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
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, revision: 3, stored: initial, blocks, store, timing: FAST })).toBe('appended');
    expect(sent.map((packet) => packet.type)).toEqual(['hello', 'update', 'bye']);
    const text = editorDoc.getXmlFragment('default').toString();
    expect(text.indexOf('Start text.')).toBeLessThan(text.indexOf('From the assistant.'));
  });

  it('asks a browser that is still loading a second time and hands it the addition', async () => {
    const { sent, editorDoc } = relay('late');
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, revision: 3, stored: initial, blocks, store, timing: FAST })).toBe('appended');
    expect(sent.map((packet) => packet.type)).toEqual(['hello', 'hello', 'update', 'bye']);
    expect(editorDoc.getXmlFragment('default').toString()).toContain('From the assistant.');
  });

  it('stores alone when nobody edits the entry', async () => {
    const { sent } = relay('none');
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, revision: 3, stored: initial, blocks, store, timing: FAST })).toBe('alone');
    expect(sent.map((packet) => packet.type)).toEqual(['hello', 'awareness', 'bye']);
    expect(stores).toBe(1);
  });

  it('gives a browser that opens the entry during the write the extended text', async () => {
    const relayed = relay('none');
    let browser: Awaited<ReturnType<typeof joiner>> | null = null;
    const storeWhileJoining = async () => {
      browser = await joiner(relayed);
      await new Promise((resolve) => setTimeout(resolve, 20));
      stores += 1;
      return 4;
    };
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, revision: 3, stored: initial, blocks, store: storeWhileJoining, timing: FAST })).toBe('alone');
    // The browser's hello is answered with the text and with who is there; sealed at the same time, either may leave first
    const types = relayed.sent.map((packet) => packet.type);
    expect([types.slice(0, 2), types.slice(2, 4).sort(), types.slice(4)]).toEqual([['hello', 'awareness'], ['awareness', 'sync'], ['bye']]);
    await browser!.take();
    const text = browser!.doc.getXmlFragment('default').toString();
    expect(text.indexOf('Start text.')).toBeGreaterThan(-1);
    expect(text.indexOf('Start text.')).toBeLessThan(text.indexOf('From the assistant.'));
  });

  it('answers a browser that said hello while the assistant waited, and merges with its own seed', async () => {
    let early: Awaited<ReturnType<typeof joiner>> | null = null;
    // Tied to the assistant's own hello, not to who is faster: what comes before it listens is lost, as on the real relay
    const relayed: ReturnType<typeof relay> = relay('none', { duringHello: async () => void (early = await joiner(relayed)) });
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, revision: 3, stored: initial, blocks, store, timing: FAST })).toBe('alone');
    expect(relayed.sent.map((packet) => packet.type)).toEqual(['hello', 'awareness', 'sync', 'awareness', 'bye']);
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
    await expect(appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, revision: 3, stored: initial, blocks, store, timing: FAST })).rejects.toBeInstanceOf(LiveBusyError);
    expect(stores).toBe(0);
    relay('none', { down: true });
    await expect(appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, revision: 3, stored: initial, blocks, store, timing: FAST })).rejects.toBeInstanceOf(LiveUnavailableError);
  });

  const append = (over: Partial<Parameters<typeof appendWhileLive>[0]> = {}) => appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, revision: 3, stored: initial, blocks, store, timing: FAST, ...over });
  const heard = async (sent: LivePacket[]) => {
    const key = await planLive.deriveKey(DM.key, CAMPAIGN, ENTRY);
    const awareness = new Awareness(new Y.Doc());
    const told = [];
    for (const packet of sent.filter((item) => item.type === 'awareness')) {
      applyAwarenessUpdate(awareness, (await planLive.open(key, packet)) ?? new Uint8Array([0]), 'remote');
      told.push(...presences(awareness).map(({ seed, saved }) => [seed, saved]));
    }
    awareness.destroy();
    return told;
  };

  it('tells the editors the version it stored, so their next save is no conflict', async () => {
    const { sent } = relay('sharing', { editorSaved: 3 });
    expect(await append()).toBe('appended');
    expect(sent.map((packet) => packet.type)).toEqual(['hello', 'awareness', 'update', 'awareness', 'bye']);
    expect(await heard(sent)).toEqual([[2, 3], [2, 4]]);
  });

  it('does not vouch for editors whose text is older than the stored one', async () => {
    const { sent } = relay('sharing', { editorSaved: 2 });
    expect(await append()).toBe('appended');
    expect(await heard(sent)).toEqual([[2, 2]]);
  });

  it('sends nothing when the editors stored a newer version or the channel ended', async () => {
    const newer = relay('sharing', { editorSaved: 4 });
    await expect(append()).rejects.toBeInstanceOf(LiveUnavailableError);
    const ended: ReturnType<typeof relay> = relay('none', { duringHello: async () => ended.end() });
    await expect(append()).rejects.toBeInstanceOf(LiveUnavailableError);
    const answered = relay('sharing', { endAfterAnswer: true });
    await expect(append()).rejects.toBeInstanceOf(LiveUnavailableError);
    for (const { sent } of [newer, ended, answered]) expect(sent.map((packet) => packet.type)).toEqual(['hello', 'bye']);
    expect(stores).toBe(0);
  });

  it('stores what an editor may have, also when the channel broke with it', async () => {
    const lost: ReturnType<typeof relay> = relay('sharing', {
      answer: (packet) => {
        if (packet.type !== 'update') return 200;
        lost.end();
        return null;
      },
    });
    expect(await append()).toBe('appended');
    expect(lost.editorDoc.getXmlFragment('default').toString()).toContain('From the assistant.');
    expect(stores).toBe(1);
  });

  it('stops without storing when the addition was refused', async () => {
    relay('sharing', { answer: (packet) => (packet.type === 'update' ? 429 : 200) });
    await expect(append()).rejects.toBeInstanceOf(LiveUnavailableError);
    expect(stores).toBe(0);
  });

  it('names what stopped it, and what helps', async () => {
    const reasonOf = async () => {
      const err: unknown = await append().catch((thrown: unknown) => thrown);
      if (!(err instanceof LiveUnavailableError)) throw new Error('not stopped');
      return [err.reason, liveFailure(err, 'https://realm.example')] as const;
    };
    const refusedWith = async (status: number) => {
      relay('none', { answer: (packet) => (packet.type === 'hello' ? status : 200) });
      return reasonOf();
    };
    expect(await refusedWith(503)).toEqual(['server', expect.stringContaining('server answer 503')]);
    expect(await refusedWith(429)).toEqual(['too-many', expect.stringContaining('Wait a minute')]);
    expect(await refusedWith(400)).toEqual(['not-understood', expect.stringContaining('https://realm.example/assistant')]);
    expect(await refusedWith(412)).toEqual(['outdated', expect.stringContaining('https://realm.example/assistant')]);
    expect(await refusedWith(403)).toEqual(['forbidden', expect.stringContaining('DM role')]);
    expect(await refusedWith(401)).toEqual(['signed-out', expect.stringContaining('connect')]);
    relay('none', { down: true });
    expect((await reasonOf())[0]).toBe('server');
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('fetch failed'))));
    expect((await reasonOf())[0]).toBe('unreachable');
    vi.stubGlobal('fetch', vi.fn(async (_: string, init?: RequestInit) => (init?.method ? Response.json({}) : new Response(new ReadableStream()))));
    expect((await reasonOf())[0]).toBe('silent');
    expect(stores).toBe(0);
  });

  it('says so when the editors have the addition but the store failed', async () => {
    const failing = vi.fn(async () => Promise.reject(new Error('down')));
    relay('sharing');
    await expect(append({ store: failing })).rejects.toBeInstanceOf(LiveUnsavedError);
    expect(failing).toHaveBeenCalledWith(true);
    relay('none');
    await expect(append({ store: failing })).rejects.toThrow('down');
    expect(failing).toHaveBeenLastCalledWith(false);
  });
});

describe('several additions at once', () => {
  it('run one after another for the same entry, also after one that failed', async () => {
    const queue = inTurn();
    const steps: string[] = [];
    const work = (name: string, fails = false) => async () => {
      steps.push(`${name} starts`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      steps.push(`${name} ends`);
      if (fails) throw new Error(name);
      return name;
    };
    const results = await Promise.allSettled([queue('a', work('first', true)), queue('a', work('second')), queue('b', work('other'))]);
    expect(results.map(({ status }) => status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    expect(steps.filter((step) => !step.startsWith('other'))).toEqual(['first starts', 'first ends', 'second starts', 'second ends']);
    expect(steps.indexOf('other starts')).toBeLessThan(steps.indexOf('second starts'));
  });
});

describe('failures outside the live channel', () => {
  const offline = new TypeError('fetch failed');

  it('says that nothing was added while nothing was sent', () => {
    expect(appendFailure(offline, false)).toMatch(/^Nothing was added.*internet connection/);
    expect(appendFailure(new Error('Only DMs may do this in this campaign.'), false)).toBe('Nothing was added to the entry. Only DMs may do this in this campaign.');
    expect(appendFailure(new SessionError('server'), false)).toMatch(/^Nothing was added/);
    expect(appendFailure(new ContentRequestError(503, 'busy'), false)).toMatch(/^Nothing was added/);
  });

  it('says so for a refused write, too', () => {
    expect(appendFailure(new ContentRequestError(409, 'conflict'), true)).toMatch(/^Nothing was added.*newer version/);
    expect(appendFailure(new ContentRequestError(403, 'No rights.'), true)).toBe('Nothing was added to the entry. No rights.');
  });

  it('leaves it open when the server did not confirm the write', () => {
    for (const err of [offline, new ContentRequestError(502, ''), new ContentRequestError(200, '')]) {
      expect(appendFailure(err, true)).toMatch(/unknown whether it was stored.*plan_read/);
      expect(appendFailure(err, true)).not.toContain('Nothing was added');
    }
  });
});
