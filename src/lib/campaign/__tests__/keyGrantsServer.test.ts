import { createServerClient } from '@supabase/ssr';
import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../../../types/database.types';
import { PAGE_ROWS } from '../../api/paging';
import { HYBRID_WRAPPED_BYTES } from '../../crypto/keyWrap';
import { loadRotationGrants, parseRewrapped, REWRAPPED_GRANTS_MAX, ROTATION_BODY_BYTES } from '../keyGrantsServer';

const CAMPAIGN = '00000000-0000-7000-8000-000000000001';
const uuid = (index: number) => `00000000-0000-7000-9000-${String(index).padStart(12, '0')}`;
const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ id: uuid(index), content_id: uuid(index), character_id: uuid(index), section: 'sheet', key_version: 1, wrapped_key: '\\x01' }));

/** A real client whose server answers at most `max_rows` rows; `failAt` breaks the content page starting there */
function serverWith(content: number, characters: number, failAt?: number) {
  const urls: URL[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    urls.push(url);
    const isContent = url.pathname.endsWith('/campaign_content_key_grants');
    const offset = Number(url.searchParams.get('offset') ?? 0);
    if (isContent && offset === failAt) return Response.json({ code: '57014', message: 'timeout' }, { status: 500 });
    return Response.json(rows(isContent ? content : characters).slice(offset, offset + PAGE_ROWS));
  });
  const client = createServerClient<Database>('http://localhost:54321', 'anon', { cookies: { getAll: () => [], setAll: () => undefined }, global: { fetch } });
  return { client, urls };
}

describe('loadRotationGrants', () => {
  it('reads every grant of the kind and version, in a fixed order', async () => {
    const server = serverWith(PAGE_ROWS * 2 + 3, 4);
    const loaded = await loadRotationGrants(server.client, CAMPAIGN, 'dm', 3);
    expect(loaded?.contentGrants).toHaveLength(PAGE_ROWS * 2 + 3);
    expect(new Set(loaded?.contentGrants.map((grant) => grant.id)).size).toBe(PAGE_ROWS * 2 + 3);
    expect(loaded?.grants).toHaveLength(4);
    expect(loaded?.grants[0].recipientKind).toBe('campaign_gm');
    for (const url of server.urls) {
      expect([url.searchParams.get('order'), url.searchParams.get('recipient_kind'), url.searchParams.get('campaign_key_version')]).toEqual(['id.asc', 'eq.campaign_gm', 'eq.3']);
    }
  });

  it('fails as a whole when a page fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await loadRotationGrants(serverWith(PAGE_ROWS + 1, 1, PAGE_ROWS).client, CAMPAIGN, 'campaign', 1)).toBeNull();
    log.mockRestore();
  });
});

describe('parseRewrapped', () => {
  const wrappedKey = Buffer.alloc(HYBRID_WRAPPED_BYTES, 1).toString('base64');
  const list = (count: number) => Array.from({ length: count }, (_, index) => ({ grantId: uuid(index), wrappedKey }));

  it('takes as many grants as a large campaign has, and they fit into the request', () => {
    const full = list(REWRAPPED_GRANTS_MAX);
    expect(parseRewrapped(full, HYBRID_WRAPPED_BYTES)).toHaveLength(REWRAPPED_GRANTS_MAX);
    // Beside them a full campaign's characters
    expect(JSON.stringify({ rewrapped: list(600), rewrappedContent: full }).length).toBeLessThan(ROTATION_BODY_BYTES);
  });

  it('rejects longer lists, unknown keys, other sizes and malformed ids', () => {
    expect(parseRewrapped(list(REWRAPPED_GRANTS_MAX + 1), HYBRID_WRAPPED_BYTES)).toBeNull();
    expect(parseRewrapped([{ grantId: uuid(1), wrappedKey, more: 1 }], HYBRID_WRAPPED_BYTES)).toBeNull();
    expect(parseRewrapped([{ grantId: uuid(1), wrappedKey: 'AQ==' }], HYBRID_WRAPPED_BYTES)).toBeNull();
    expect(parseRewrapped([{ grantId: 'x', wrappedKey }], HYBRID_WRAPPED_BYTES)).toBeNull();
    expect(parseRewrapped('x', HYBRID_WRAPPED_BYTES)).toBeNull();
  });

  it('reads a missing list as empty', () => {
    expect(parseRewrapped(undefined, HYBRID_WRAPPED_BYTES)).toEqual([]);
  });
});
