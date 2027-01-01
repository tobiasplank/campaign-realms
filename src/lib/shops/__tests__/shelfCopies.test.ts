/** Which papers get a copy to read, for whom, and which stay shut. The server is kept in memory. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenDocument } from '../../documents';
import type { OpenShop } from '../index';

const h = vi.hoisted(() => ({
  world: { outline: [] as { id: string; kind: string }[], shops: [] as unknown[], documents: [] as unknown[], sent: [] as { url: string; body: string }[], sealed: [] as { kind: string; visibility: string; payload: unknown; recipients?: { userId: string }[] }[], updated: [] as unknown[], deleted: [] as string[], answer: 200, loads: 0 },
}));
const { world } = h;

vi.mock('../../campaignContent/client', async (original) => {
  const actual = await original<typeof import('../../campaignContent/client')>();
  return {
    ...actual,
    fetchContentOutline: async () => h.world.outline,
    requestContentOutline: async () => h.world.outline,
    deleteCampaignContent: async (_campaign: string, id: string) => void h.world.deleted.push(id),
    sealedStored: () => undefined,
    sealCampaignContent: async (_kinds: unknown, input: { id: string; kind: string; visibility: string; payload: unknown; recipients?: { userId: string }[] }) => {
      h.world.sealed.push(input);
      return { body: { kind: input.kind, visibility: input.visibility, envelope: { revision: 1 }, grants: [] }, handle: { id: input.id, revision: 1 } };
    },
  };
});
vi.mock('../../campaignContent/library', async (original) => ({ ...(await original<object>()), saveWithRetry: async (save: () => Promise<unknown>) => save() }));
vi.mock('../../api/client', async (original) => ({
  ...(await original<object>()),
  fetchWire: async (url: string, init: { body: string }, _parse: unknown, fail: (status: number, message: string) => Error) => {
    if (h.world.answer !== 200) throw fail(h.world.answer, '');
    h.world.sent.push({ url, body: init.body });
    return {};
  },
}));
vi.mock('../index', () => ({
  shopUsable: ({ handle }: { handle: { former?: unknown } }) => !handle.former,
  loadShops: async () => h.world.shops,
  updateShop: async (_campaign: string, _id: string, change: (shop: unknown, secret: unknown) => unknown) => {
    const { payload, secret } = h.world.shops[0] as { payload: unknown; secret: { payload: unknown } };
    h.world.updated.push(change(payload, secret.payload));
  },
}));
vi.mock('../../documents/shopPapers', async (original) => ({
  ...(await original<object>()),
  loadPaperStore: async () => {
    h.world.loads++;
    return { documents: h.world.documents, known: new Set((h.world.documents as { id: string }[]).map(({ id }) => id)), recipients: { characters: [{ characterId: '01900000-0000-7000-8000-0000000000c1', ownerId: 'user-1' }], memberships: [], publicKeys: [{ userId: 'user-1', publicKeys: {} }] } };
  },
}));

const { emptyShop, emptyShopSecret } = await import('../shop');

const PAPER = '01900000-0000-7000-8000-00000000000a';
const DOCUMENT = '01900000-0000-7000-8000-00000000000b';
const TEXT = '01900000-0000-7000-8000-00000000000c';
const look = { kind: 'note' as const, cover: 'Lost cat' };
const VEIL = '01900000-0000-7000-8000-00000000000d';
const document = (change: object = {}, inside: object = {}) =>
  ({
    id: DOCUMENT,
    payload: { v: 1, kind: 'note', cover: 'Lost cat', textId: TEXT, ...change },
    record: { visibility: 'gm', grants: [] },
    handle: { id: DOCUMENT, revision: 3 },
    seal: null,
    place: null,
    secret: { payload: { notes: 'The cat is a spy' } },
    inside: { state: 'open', row: { payload: { v: 1, documentId: DOCUMENT, title: 'Lost', pages: ['Grey, answers to Ash.'], ...inside }, record: { visibility: 'gm', grants: [] }, handle: { id: TEXT, revision: 4 } }, fragments: [{ id: VEIL, payload: { text: 'a hidden passage' } }] },
  }) as unknown as OpenDocument;
const shop = (change: object = {}, paper: object = look) =>
  ({
    id: 'shop',
    visibility: 'party',
    payload: { ...emptyShop('Reed & Rope'), papers: [{ id: PAPER, look: paper, price: 5 }], ...change },
    secret: { payload: { ...emptyShopSecret('shop'), papers: { [PAPER]: DOCUMENT } } },
    handle: { id: 'shop', revision: 2 },
    record: { visibility: 'party', rekeyRequired: false, grants: [] },
  }) as unknown as OpenShop;
const T0 = Date.UTC(2026, 11, 27);
let run: (now?: number) => Promise<number>;

beforeEach(async () => {
  Object.assign(world, { outline: [{ id: 'shop', kind: 'shop' }], shops: [shop()], documents: [document()], sent: [], sealed: [], updated: [], deleted: [], answer: 200, loads: 0 });
  vi.resetModules();
  const { reconcileShelfCopies } = await import('../shelfCopies');
  run = (now = T0) => reconcileShelfCopies('campaign', {} as never, {} as never, now);
});

describe('papers without a seal in a shop', () => {
  it('get a copy without hidden passages and notes, with what it was made from', async () => {
    expect(await run()).toBe(1);
    expect(JSON.parse(world.sent[0].body)).toMatchObject({ shop: { id: 'shop', revision: 2 }, document: { id: DOCUMENT, revision: 3 }, text: { id: TEXT, revision: 4 }, rows: [{ id: PAPER, kind: 'shop_paper', visibility: 'party' }] });
    const text = JSON.stringify(world.sealed);
    expect(text).toContain('answers to Ash');
    for (const secret of ['spy', 'hidden passage', DOCUMENT, TEXT]) expect(text).not.toContain(secret);
  });

  it('go to exactly those who see the shop', async () => {
    const selected = { visibility: 'selected', record: { visibility: 'selected', rekeyRequired: false, grants: [{ recipientKind: 'user', recipientId: 'user-1' }] } };
    world.shops = [{ ...shop({ show: 'place', audience: 'c:01900000-0000-7000-8000-0000000000c1' }), ...selected }];
    expect(await run()).toBe(1);
    expect(world.sealed[0]).toMatchObject({ visibility: 'selected', recipients: [{ userId: 'user-1' }] });
    // The shop itself has to reach its new readers first
    world.shops = [{ ...shop({ show: 'place', audience: 'c:01900000-0000-7000-8000-0000000000c1' }), ...selected, record: { ...selected.record, grants: [] } }];
    expect(await run()).toBe(0);
  });

  it('get none when they have one, are sealed or lie in a hidden shop, and no document is loaded for that', async () => {
    world.outline.push({ id: PAPER, kind: 'shop_paper' });
    expect(await run()).toBe(0);
    world.outline.pop();
    world.shops = [shop({}, { ...look, seal: 'red', sealed: true })];
    expect(await run()).toBe(0);
    world.shops = [{ ...shop(), visibility: 'gm' }];
    expect(await run()).toBe(0);
    expect(world.loads).toBe(0);
  });

  it('that no shop has any more leave nothing to read behind', async () => {
    const { pictureIdOf } = await import('../shelfCopy');
    const LEFT = '01900000-0000-7000-8000-00000000001f';
    world.outline.push(...[PAPER, pictureIdOf(PAPER), LEFT, pictureIdOf(LEFT)].map((id) => ({ id, kind: 'shop_paper' })));
    await run();
    expect(world.deleted).toEqual([LEFT]);
    // Never while a shop can't be read: it may be its paper
    world.deleted = [];
    world.outline.push({ id: 'closed-shop', kind: 'shop' });
    await run();
    expect(world.deleted).toEqual([]);
  });

  it('are shown anew when they are sealed by now, and nothing of them is stored', async () => {
    world.documents = [document({ seal: 'red' })];
    expect(await run()).toBe(0);
    expect(world.sealed).toEqual([]);
    const [{ shop: next, secret }] = world.updated as { shop: { papers: { id: string; look: object }[] }; secret: { papers: Record<string, string> } }[];
    expect(next.papers).toHaveLength(1);
    expect(next.papers[0].id).not.toBe(PAPER);
    expect(next.papers[0].look).toMatchObject({ seal: 'red', sealed: true });
    expect(secret.papers).toEqual({ [next.papers[0].id]: DOCUMENT });
  });

  it('wait a while after a failure, not after a change that came in between', async () => {
    world.answer = 409;
    expect(await run()).toBe(0);
    world.answer = 200;
    expect(await run()).toBe(1);
    world.answer = 500;
    const failed = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await run()).toBe(0);
    expect(failed).toHaveBeenCalledOnce();
    failed.mockRestore();
    world.answer = 200;
    expect(await run(T0 + 60_000)).toBe(0);
    expect(await run(T0 + 6 * 60_000)).toBe(1);
  });
});
