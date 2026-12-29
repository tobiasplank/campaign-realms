import { beforeEach, expect, it, vi } from 'vitest';

/** Storing a fight report where its id is in use already */
const { server } = vi.hoisted(() => ({ server: { refusal: null as Error | null, reports: [] as string[], stored: null as unknown } }));

vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<typeof import('../../campaignContent/client')>()),
  saveCampaignContent: async (_schema: unknown, { payload }: { payload: unknown }) => {
    if (server.refusal) throw server.refusal;
    server.stored = payload;
  },
  requestContentOutline: async () => server.reports.map((id) => ({ id, kind: 'encounter_report', visibility: 'party', rekeyRequired: false })),
}));
vi.mock('../client', () => ({ readsWhole: () => true }));
vi.mock('../pastFights', () => ({ loadEndedEncounter: async () => ({ events: [{}] }) }));
vi.mock('../notes', () => ({ loadEncounterNotes: async () => new Map() }));
vi.mock('../shownHitPoints', () => ({ shownState: () => ({ as: 'shown' }) }));
vi.mock('../conceal', () => ({ playerView: (state: unknown) => state }));
vi.mock('../reportState', () => ({ buildReport: (state: unknown) => state }));

import { ContentRequestError } from '../../campaignContent/client';
import { storeReport } from '../reports';

const [keys, identity] = [{}, {}] as [Parameters<typeof storeReport>[2], Parameters<typeof storeReport>[3]];
const store = () => storeReport('c', 'fight', keys, identity);

beforeEach(() => Object.assign(server, { refusal: null, reports: [], stored: null }));

it('stores the report, or finds that another DM browser was faster', async () => {
  expect(await store()).toBe('stored');
  Object.assign(server, { refusal: new ContentRequestError(409, '', true), reports: ['other', 'fight'] });
  expect(await store()).toBe('exists');
});

it('says when other content takes the place of the report', async () => {
  Object.assign(server, { refusal: new ContentRequestError(409, '', true), reports: ['other'] });
  expect(await store()).toBe('blocked');
});

it('takes no other conflict for a stored report', async () => {
  server.refusal = new ContentRequestError(409, 'The campaign is archived');
  await expect(store()).rejects.toBe(server.refusal);
});

it('stores the hit points everyone sees, not the last ones a closed page of the player reported', async () => {
  await store();
  expect(server.stored).toMatchObject({ as: 'shown' });
});
