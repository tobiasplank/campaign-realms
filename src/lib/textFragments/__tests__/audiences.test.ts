import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Who receives a passage: its audience, and with a document only those of it who hold the paper */
const { steps, server } = vi.hoisted(() => ({ steps: [] as string[], server: { records: [] as { id: string; kind: string }[], opened: {} as Record<string, unknown>, people: {} as unknown } }));

vi.mock('../../campaignContent/client', () => ({
  saveCampaignContent: async (_kinds: unknown, input: { id?: string; visibility: string; recipients?: { userId: string }[] }) => {
    steps.push([input.visibility, ...(input.recipients ?? []).map((entry) => entry.userId)].join(':'));
    return {};
  },
  deleteCampaignContent: async (_campaign: string, id: string) => void steps.push(`delete:${id}`),
  fetchCampaignContent: async (_campaign: string, kinds: string[]) => server.records.filter((record) => kinds.includes(record.kind)),
  fetchContentOutline: async () => server.records,
  requestContentOutline: async () => server.records,
  openCampaignContent: async (_kinds: unknown, record: { id: string }) => server.opened[record.id] ?? { ok: false },
}));
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));
vi.mock('../../wiki/store', async (original) => ({ ...(await original<typeof import('../../wiki/store')>()), fetchWikiRecipients: async () => server.people }));

import { reconcileFragmentAudiences, saveFragments, veilToken, type OpenFragment } from '..';

const [X, Y, F, G] = [1, 2, 3, 4].map((n) => `01a2a900-0000-7000-8000-00000000000${n}`);
const both = `c:${X} c:${Y}`;
const recipients = {
  characters: [{ characterId: X, ownerId: 'mira' }, { characterId: Y, ownerId: 'tam' }],
  memberships: [],
  publicKeys: [{ userId: 'mira', publicKeys: {} }, { userId: 'tam', publicKeys: {} }],
} as unknown as Parameters<typeof saveFragments>[5];
const [keys, me] = [{}, {}] as [Parameters<typeof saveFragments>[6], Parameters<typeof saveFragments>[7]];
const text = `The messenger came. ${veilToken(F)}`;
const stored = (visibility: string, ...users: string[]) =>
  ({ id: F, payload: { v: 1, entryId: 't', audience: both, text: 'He lied.' }, handle: {}, record: { id: F, visibility, rekeyRequired: false, grants: users.map((recipientId) => ({ recipientKind: 'user', recipientId })) } }) as unknown as OpenFragment;
const save = (previous: OpenFragment[], hold: 'gm' | undefined, only?: string[]) => saveFragments('c', 't', text, [{ id: F, audience: both, text: 'He lied.' }], previous, recipients, keys, me, hold, [], only);

beforeEach(() => {
  steps.length = 0;
  Object.assign(server, { records: [], opened: {}, people: recipients });
});

describe('passages', () => {
  it('go to their whole audience, with a document only to its holders', async () => {
    await save([], undefined);
    await save([], undefined, ['tam', 'someone else']);
    await save([], undefined, []);
    await save([], 'gm', ['tam']);
    expect(steps).toEqual(['selected:mira:tam', 'selected:tam', 'gm', 'gm']);
  });

  it('leave a former holder and are left alone when nothing changed', async () => {
    await save([stored('selected', 'mira')], undefined, ['tam']);
    expect(steps).toEqual(['selected:tam']);
    steps.length = 0;
    await save([stored('selected', 'tam')], undefined, ['tam']);
    expect(steps).toEqual([]);
  });

  it('of documents are not widened to their audience again', async () => {
    const add = (id: string, entryId: string) => {
      const { payload, handle, record } = stored('selected', 'tam');
      server.records.push({ ...record, id, kind: 'text_fragment' });
      server.opened[id] = { ok: true, value: { kind: 'text_fragment', payload: { ...payload, entryId } }, handle };
    };
    server.records.push({ id: 'paper', kind: 'document_text' }, { id: 'quest', kind: 'quest' });
    add(F, 'paper');
    expect(await reconcileFragmentAudiences('c', keys, me)).toBe(0);
    add(G, 'quest');
    expect(await reconcileFragmentAudiences('c', keys, me)).toBe(1);
    expect(steps).toEqual(['selected:mira:tam']);
  });
});
