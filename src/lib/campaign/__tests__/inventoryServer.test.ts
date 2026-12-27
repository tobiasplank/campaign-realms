import { createServerClient } from '@supabase/ssr';
import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../../../types/database.types';
import { PAGE_ROWS } from '../../api/paging';
import { loadLedger, type LedgerScope } from '../inventoryServer';

const CAMPAIGN = '00000000-0000-7000-8000-000000000001';
const ME = '00000000-0000-7000-8000-0000000000aa';
const OTHER = '00000000-0000-7000-8000-0000000000bb';
const uuid = (index: number) => `00000000-0000-7000-9000-${String(index).padStart(12, '0')}`;

/** A row as PostgREST answers it: the holder's wrap and the entry it belongs to */
const row = (index: number, more: Record<string, unknown> = {}) => ({
  id: uuid(index),
  character_id: uuid(1),
  party_id: null as string | null,
  recipient_id: OTHER,
  wrapped_key: '\\x01',
  entry: {
    id: uuid(index), author_id: ME, author_role: 'dm', status: 'applied', distribution_id: null, dm_key_version: 1, reader_key_version: 1,
    dm_wrapped_key: '\\x02', iv: '\\x03', ciphertext: '\\x04', signature: '\\x05', created_at: new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString(),
    decided_by: null, shop_id: null, check_state: null,
  },
  ...more,
});

/** A real client whose server answers at most `max_rows` rows, as ours does; `failAt` breaks the page starting there */
function serverWith(rows: ReturnType<typeof row>[], failAt?: number, left: Record<string, unknown>[] = []) {
  /** Requests for rows with keys, and for entries without any */
  const urls: URL[] = [];
  const leftUrls: URL[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname.endsWith('/campaign_inventory_entries')) {
      leftUrls.push(url);
      return Response.json(left);
    }
    urls.push(url);
    const offset = Number(url.searchParams.get('offset') ?? 0);
    if (offset === failAt) return Response.json({ code: '57014', message: 'timeout' }, { status: 500 });
    const wanted = (column: 'character_id' | 'party_id') => url.searchParams.get(column)?.match(/^in\.\((.*)\)$/)?.[1].split(',');
    const [characters, parties] = [wanted('character_id'), wanted('party_id')];
    const found = rows.filter((entry) => (!characters || characters.includes(entry.character_id)) && (!parties || (entry.party_id !== null && parties.includes(entry.party_id))));
    const limit = Math.min(Number(url.searchParams.get('limit') ?? PAGE_ROWS), PAGE_ROWS);
    return Response.json(found.slice(offset, offset + limit));
  });
  const client = createServerClient<Database>('http://localhost:54321', 'anon', { cookies: { getAll: () => [], setAll: () => undefined }, global: { fetch } });
  return { client, urls, leftUrls };
}

const load = (server: ReturnType<typeof serverWith>, scope: LedgerScope) => loadLedger(server.client, CAMPAIGN, ME, scope);

describe('loadLedger', () => {
  it('reads every entry of a ledger longer than one answer, in a fixed order', async () => {
    const server = serverWith(Array.from({ length: PAGE_ROWS * 2 + 7 }, (_, index) => row(index + 1)));
    const entries = await load(server, { characterIds: [uuid(1)], partyIds: [] });
    expect(entries).toHaveLength(PAGE_ROWS * 2 + 7);
    expect(entries?.at(-1)?.id).toBe(uuid(PAGE_ROWS * 2 + 7));
    expect(server.urls).toHaveLength(3);
    expect(server.urls.every((url) => url.searchParams.get('order') === 'id.asc')).toBe(true);
  });

  it('fails as a whole when a later page fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const server = serverWith(Array.from({ length: PAGE_ROWS + 5 }, (_, index) => row(index + 1)), PAGE_ROWS);
    expect(await load(server, { all: true })).toBeNull();
    log.mockRestore();
  });

  it('finds the own key of a party entry beyond the first page', async () => {
    const party = uuid(9);
    const entry = row(1).entry;
    const others = Array.from({ length: PAGE_ROWS }, (_, index) => row(index + 1, { character_id: null, party_id: party, entry }));
    const server = serverWith([...others, row(PAGE_ROWS + 1, { character_id: null, party_id: party, recipient_id: ME, entry })]);
    const entries = await load(server, { characterIds: [], partyIds: [party] });
    expect(entries).toHaveLength(1);
    expect(entries?.[0].readerWrappedKey).toBe('AQ==');
  });

  it('finds entries of a storage whose readers are all gone, for DM roles to share again', async () => {
    const party = uuid(9);
    const server = serverWith([row(1, { character_id: null, party_id: party })], undefined, [{ ...row(2).entry, party_id: party, readers: [] }]);
    const entries = await load(server, { characterIds: [], partyIds: [party] });
    expect(entries?.map((entry) => [entry.id, entry.partyId, entry.characterId, entry.readerWrappedKey])).toEqual([[uuid(1), party, null, null], [uuid(2), party, null, null]]);
    expect(server.leftUrls.map((url) => [url.searchParams.get('readers'), url.searchParams.get('party_id')])).toEqual([['is.null', `in.(${party})`]]);
    // Characters keep their rows, so nobody asks for theirs
    await load(server, { characterIds: [uuid(1)], partyIds: [] });
    expect(server.leftUrls).toHaveLength(1);
    await load(server, { all: true, only: 'pending' });
    expect([server.leftUrls[1].searchParams.get('party_id'), server.leftUrls[1].searchParams.get('status')]).toEqual(['not.is.null', 'eq.pending']);
  });

  it('asks for many holders in groups and for all of them', async () => {
    const holders = Array.from({ length: 120 }, (_, index) => uuid(index + 1));
    const server = serverWith(holders.map((id, index) => row(index + 1, { character_id: id })));
    expect(await load(server, { characterIds: holders, partyIds: [] })).toHaveLength(120);
    expect(server.urls).toHaveLength(3);
  });

  it('narrows to open requests and waiting transfers', async () => {
    const server = serverWith([row(1)]);
    await load(server, { all: true, only: 'pending' });
    await load(server, { all: true, only: 'checks' });
    expect(server.urls.map((url) => [url.searchParams.get('entry.status'), url.searchParams.get('entry.check_state')])).toEqual([['eq.pending', null], [null, 'eq.waiting']]);
  });
});
