import { beforeEach, expect, it, vi } from 'vitest';

/** Looking after the passages of documents, with the real passage code: it may change who reads one, never delete one */
const { steps, server } = vi.hoisted(() => ({ steps: [] as string[], server: { records: [] as { id: string; kind: string }[], opened: {} as Record<string, unknown> } }));

vi.mock('../../campaignContent/client', () => ({
  saveCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; previous?: { id: string } }) => void steps.push(`${input.kind}:${input.visibility}:${input.previous?.id}`),
  deleteCampaignContent: async (_campaign: string, id: string) => void steps.push(`delete:${id}`),
  fetchCampaignContent: async (_campaign: string, kinds: string[]) => server.records.filter((record) => kinds.includes(record.kind)),
  fetchContentOutline: async () => server.records,
  requestContentOutline: async () => server.records,
  openCampaignContent: async (_kinds: unknown, record: { id: string }) => server.opened[record.id] ?? { ok: false },
}));
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));
vi.mock('../../wiki/store', async (original) => ({ ...(await original<typeof import('../../wiki/store')>()), fetchWikiRecipients: async () => ({ characters: [{ characterId: X, ownerId: 'mira' }], memberships: [], publicKeys: [{ userId: 'mira', publicKeys: {} }] }) }));
vi.mock('../seals', () => ({ fetchDocumentNotes: async () => ({ seals: [], steps: [], sealedKeys: [] }), sealDocument: async () => null, breakSeal: async () => null, isWhole: (seal: { brokenAt: string | null } | null | undefined) => Boolean(seal && seal.brokenAt === null) }));

import { reconcileDocuments } from '..';
import { veilToken } from '../../textFragments';

const [X, OLD, NEW] = [1, 2, 3].map((n) => `01a2a900-0000-7000-8000-00000000000${n}`);
const [keys, me] = [{}, {}] as [Parameters<typeof reconcileDocuments>[1], Parameters<typeof reconcileDocuments>[2]];

const add = (id: string, kind: string, payload: object) => {
  // Mira holds the paper; its passages still wait with the Dungeon Masters
  const holds = kind !== 'text_fragment';
  const record = { id, kind, visibility: holds ? 'selected' : 'gm', rekeyRequired: false, createdAt: '2026-12-24T10:00:00Z', grants: holds ? [{ recipientKind: 'user', recipientId: 'mira' }] : [] };
  server.records.push(record);
  server.opened[id] = { ok: true, value: { kind, payload }, handle: { id } };
};
const held = (id: string) => add(id, 'text_fragment', { v: 1, entryId: 'inside', audience: `c:${X}`, text: 'He lied.', held: true });

beforeEach(() => {
  steps.length = 0;
  Object.assign(server, { records: [], opened: {} });
  add('paper', 'document', { v: 1, kind: 'letter', cover: '', textId: 'inside' });
});

it('hands out waiting passages and keeps one another tab has just written', async () => {
  // The text was loaded before the other tab saved it, the passages after that
  add('inside', 'document_text', { v: 1, documentId: 'paper', title: 'To Mira', pages: [`Come. ${veilToken(OLD)}`] });
  held(OLD);
  held(NEW);
  await reconcileDocuments('c', keys, me, false);
  expect(steps).toEqual([`text_fragment:selected:${OLD}`]);
  // With the new text the next run brings the new one
  steps.length = 0;
  add('inside', 'document_text', { v: 1, documentId: 'paper', title: 'To Mira', pages: [`Come. ${veilToken(OLD)} ${veilToken(NEW)}`] });
  await reconcileDocuments('c', keys, me, false);
  expect(steps).toContain(`text_fragment:selected:${NEW}`);
  expect(steps.filter((step) => step.startsWith('delete'))).toEqual([]);
});
