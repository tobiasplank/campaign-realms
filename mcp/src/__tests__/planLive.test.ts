import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { appendWhileLive, eventsOf, LiveBusyError, LiveUnavailableError } from '../planLive';
import { deriveLiveKey, openLive, parseLivePacket, sealLive, type LivePacket } from '../../../src/lib/planning/live';
import { seedDoc } from '../../../src/lib/planning/liveText';
import type { PlanDoc } from '../../../src/lib/planning/doc';

const CAMPAIGN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const ENTRY = '01a27d81-6694-74d5-b222-a37b62703518';
const DM = { key: new Uint8Array(32).fill(7), version: 1 };
const FAST = { ready: 500, sync: 300, settle: 20 };
const initial = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start text.' }] }] } as PlanDoc;
const blocks = [{ type: 'paragraph', content: [{ type: 'text', text: 'From the assistant.' }] }] as PlanDoc['content'];

type Editor = 'none' | 'sharing' | 'silent';

/** A relay with one editor: `sharing` answers hello with its document, `silent` only shows its cursor */
function relay(editor: Editor, options: { down?: boolean } = {}) {
  const sent: LivePacket[] = [];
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
    const key = await deriveLiveKey(DM.key, CAMPAIGN, ENTRY);
    if (packet.type === 'hello' && editor !== 'none') {
      const bytes = await openLive(key, packet);
      const answer = editor === 'sharing' ? await sealLive(key, ENTRY, 'sync', '0123456789abcdef', DM.version, Y.encodeStateAsUpdate(editorDoc, bytes ?? undefined)) : await sealLive(key, ENTRY, 'awareness', '0123456789abcdef', DM.version, new Uint8Array([0]));
      push(`event: live\ndata: ${JSON.stringify({ ...answer, from: '5feeb93f-0f87-483b-b26f-67fa5a0112d1' })}\n\n`);
    }
    if (packet.type === 'update') Y.applyUpdate(editorDoc, (await openLive(key, packet)) ?? new Uint8Array());
    return new Response('{"success":true}', { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sent, editorDoc };
}

afterEach(() => vi.unstubAllGlobals());

describe('live writes into planning entries (D7)', () => {
  it('reads server-sent events across chunks', () => {
    const first = eventsOf('retry: 3000\n\nevent: ready\ndata: {}\n\nevent: live\ndata: {"a"');
    expect(first.events).toEqual([{ event: 'ready', data: '{}' }]);
    const second = eventsOf(`${first.rest}:1}\n\n: keep-alive\n\n`);
    expect(second.events).toEqual([{ event: 'live', data: '{"a":1}' }]);
  });

  it('hands the addition to an open editor', async () => {
    const { sent, editorDoc } = relay('sharing');
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, blocks, timing: FAST })).toBe('appended');
    expect(sent.map((packet) => packet.type)).toEqual(['hello', 'update', 'bye']);
    const text = editorDoc.getXmlFragment('default').toString();
    expect(text.indexOf('Start text.')).toBeLessThan(text.indexOf('From the assistant.'));
  });

  it('stores alone when nobody edits the entry', async () => {
    const { sent } = relay('none');
    expect(await appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, blocks, timing: FAST })).toBe('alone');
    expect(sent.map((packet) => packet.type)).toEqual(['hello', 'bye']);
  });

  it('stops when an editor is there but shares no text, or the channel is down', async () => {
    relay('silent');
    await expect(appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, blocks, timing: FAST })).rejects.toBeInstanceOf(LiveBusyError);
    relay('none', { down: true });
    await expect(appendWhileLive({ campaignId: CAMPAIGN, entryId: ENTRY, dm: DM, blocks, timing: FAST })).rejects.toBeInstanceOf(LiveUnavailableError);
  });
});
