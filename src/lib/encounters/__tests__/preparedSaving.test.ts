/**
 * A prepared encounter that is changed and started right away: the list holds
 * what was just stored, and the mark "played" reaches the newest version.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncounterPayload } from '../prepared';

/** The one stored row; `refuse` answers every save with that status, `late` is stored by someone else before the next save arrives */
const { server } = vi.hoisted(() => ({ server: { row: null as { revision: number; payload: unknown } | null, refuse: 0, late: [] as unknown[], saves: 0 } }));

vi.mock('../../campaignContent/client', async (original) => {
  const { ContentRequestError } = await original<typeof import('../../campaignContent/client')>();
  return {
    ContentRequestError,
    saveCampaignContent: async (_kinds: unknown, input: { payload: unknown; previous?: { revision: number } }) => {
      server.saves += 1;
      if (server.refuse) throw new ContentRequestError(server.refuse, '');
      if (server.row && server.late.length > 0) server.row = { revision: server.row.revision + 1, payload: server.late.shift() };
      if ((input.previous?.revision ?? 0) !== (server.row?.revision ?? 0)) throw new ContentRequestError(409, '');
      server.row = { revision: (server.row?.revision ?? 0) + 1, payload: input.payload };
      return { id: 'e1', revision: server.row.revision };
    },
    requestContentRow: async () => (server.row ? { id: 'e1', updatedAt: '2026-12-29T20:00:00Z', ...server.row } : null),
    openCampaignContent: async (_kinds: unknown, record: { revision: number; payload: unknown }) => ({ ok: true, value: { kind: 'encounter', payload: record.payload }, handle: { id: 'e1', revision: record.revision } }),
  };
});

import { markPlayed, savePreparedEncounter, withStored, type OpenEncounter } from '../sources';

const CAMPAIGN = 'c';
const AT = '2026-12-29T21:00:00.000Z';
const keys = {} as Parameters<typeof markPlayed>[3];
const identity = {} as Parameters<typeof markPlayed>[4];
const encounter = (name: string) => ({ name, participants: [] }) as unknown as EncounterPayload;
const save = (name: string, previous: OpenEncounter | null) => savePreparedEncounter(CAMPAIGN, encounter(name), previous, keys, identity);

beforeEach(() => {
  Object.assign(server, { row: null, refuse: 0, late: [], saves: 0 });
});

describe('a prepared encounter that is changed and started right away', () => {
  it('stands in the list as it was just stored and takes the mark at once', async () => {
    const first = await save('Goblins', null);
    const list = withStored([{ ...first, id: 'e2' }, first], await save('Ogres', first));
    expect(list.map((item) => [item.id, item.payload.name])).toEqual([['e1', 'Ogres'], ['e2', 'Goblins']]);
    server.saves = 0;
    await markPlayed(CAMPAIGN, list[0], AT, keys, identity);
    expect(server.saves).toBe(1);
    expect(server.row?.payload).toMatchObject({ name: 'Ogres', playedAt: AT });
  });

  it('marks the newest version when it was changed since it was loaded', async () => {
    const loaded = await save('Goblins', null);
    await save('Ogres', loaded);
    await markPlayed(CAMPAIGN, loaded, AT, keys, identity);
    expect(server.row?.payload).toMatchObject({ name: 'Ogres', playedAt: AT });
  });

  it('needs no mark when it was deleted', async () => {
    const loaded = await save('Goblins', null);
    server.row = null;
    await expect(markPlayed(CAMPAIGN, loaded, AT, keys, identity)).resolves.toBeUndefined();
    expect(server.row).toBeNull();
  });

  it('passes a lasting failure on, so the page can say so', async () => {
    const loaded = await save('Goblins', null);
    server.late = ['A', 'B', 'C', 'D'].map(encounter);
    await expect(markPlayed(CAMPAIGN, loaded, AT, keys, identity)).rejects.toMatchObject({ status: 409 });
    server.saves = 0;
    server.refuse = 413;
    await expect(markPlayed(CAMPAIGN, loaded, AT, keys, identity)).rejects.toMatchObject({ status: 413 });
    expect(server.saves).toBe(1);
  });
});
