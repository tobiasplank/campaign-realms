import type { APIContext, APIRoute } from 'astro';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE as DELETE_FILES } from '../../../../pages/api/campaigns/[id]/map-files';
import { GET, POST, PUT } from '../../../../pages/api/campaigns/[id]/map-fogs';
import { GET as GET_VIEWS } from '../../../../pages/api/campaigns/[id]/map-views';

type Row = Record<string, unknown>;
const database = vi.hoisted(() => ({
  role: 'dm' as string | null,
  tables: {} as Record<string, Record<string, unknown>[]>,
  rpc: vi.fn(),
  deleted: vi.fn(),
  removal: vi.fn(),
}));

vi.mock('../../../storage/removals', () => ({ startRemoval: database.removal }));
vi.mock('../../../storage/media', async (original) => ({ ...(await original<object>()), deleteMedia: database.deleted }));
vi.mock('../../../supabase', () => ({
  createSupabaseServiceClient: () => ({}),
  createSupabaseServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: '00000000-0000-4000-8000-0000000000aa' } } }) },
    from: (table: string) => {
      let rows = table === 'campaign_members' ? (database.role ? [{ role: database.role }] : []) : (database.tables[table] ?? []);
      const query = {
        select: () => query,
        order: () => query,
        range: () => query,
        eq: (column: string, value: unknown) => {
          rows = rows.filter((row) => !(column in row) || row[column] === value);
          return query;
        },
        in: (column: string, values: unknown[]) => {
          rows = rows.filter((row) => values.includes(row[column]));
          return query;
        },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(done),
      };
      return query;
    },
    rpc: database.rpc,
  }),
}));

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const ME = '00000000-0000-4000-8000-0000000000aa';
const [CAMPAIGN, MAP, VIEW, OTHER_VIEW] = [id(1), id(2), id(3), id(4)];
const GROUP = `p:${id(5)}`;
const bytes = (length: number) => `\\x${'ab'.repeat(length)}`;
const base64 = (length: number) => Buffer.from('ab'.repeat(length), 'hex').toString('base64');
const SEALED = { iv: base64(12), ciphertext: base64(1024) };
const FOG = { view: VIEW, group: null, revision: 2, ...SEALED, seen: null };
const file = (value: number, owner = ME) => `${owner}/${id(value)}.bin`;

async function ask(route: APIRoute, { query = '', body, campaign = CAMPAIGN }: { query?: string; body?: unknown; campaign?: string } = {}) {
  const url = new URL(`https://realm.test/api/campaigns/${campaign}/x${query}`);
  const request = new Request(url, body === undefined ? {} : { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const response = await route({ url, request, params: { id: campaign }, locals: { locale: 'en' } } as unknown as APIContext);
  return { status: response.status, body: (await response.json()) as unknown };
}

beforeEach(() => {
  database.role = 'dm';
  database.rpc.mockReset().mockResolvedValue({ data: 3, error: null });
  database.deleted.mockReset().mockResolvedValue(true);
  database.removal.mockReset();
  const row = (view: string): Row => ({ view_id: view, campaign_id: CAMPAIGN, map_id: MAP, group_key: GROUP, revision: 1, iv: bytes(12), ciphertext: bytes(1024), files: [file(11)] });
  database.tables = {
    campaign_content: [{ id: MAP, campaign_id: CAMPAIGN, kind: 'map' }, { id: VIEW, campaign_id: CAMPAIGN, kind: 'map_view' }, { id: OTHER_VIEW, campaign_id: CAMPAIGN, kind: 'map_view' }],
    campaign_map_fogs: [row(VIEW)],
    campaign_map_views: [{ id: VIEW, campaign_id: CAMPAIGN, revision: 4, iv: bytes(12), ciphertext: bytes(1024) }],
  };
});

describe('route of the fog', () => {
  it('gives DM roles the fog of a map and tells which maps have one', async () => {
    expect(await ask(GET)).toEqual({ status: 200, body: { success: true, fogs: [{ view: VIEW, map: MAP, group: GROUP }] } });
    expect(await ask(GET, { query: `?map=${MAP}` })).toEqual({ status: 200, body: { success: true, fogs: [{ view: VIEW, group: GROUP, revision: 1, ...SEALED }] } });
    expect(await ask(GET, { query: `?maps=${id(98)},${MAP}` })).toEqual({ status: 200, body: { success: true, fogs: [{ map: MAP, view: VIEW, group: GROUP, revision: 1, ...SEALED }] } });
    for (const query of ['?map=x', '?maps=', '?maps=x', `?map=${MAP}&maps=${MAP}`, `?maps=${Array.from({ length: 9 }, (_, n) => id(n)).join()}`]) expect((await ask(GET, { query })).status).toBe(400);
  });

  it.each([['player', 403], ['guest', 403], [null, 404]] as const)('gives a %s nothing', async (role, status) => {
    database.role = role;
    const answers = [await ask(GET), await ask(GET, { query: `?maps=${MAP}` }), await ask(PUT, { body: { mapId: MAP, groups: [FOG] } }), await ask(POST, { body: { action: 'lift' } })];
    expect(answers.map((answer) => answer.status)).toEqual([status, status, status, status]);
    expect(database.rpc).not.toHaveBeenCalled();
  });

  it('stores fog only of a map of this campaign', async () => {
    expect((await ask(PUT, { body: { mapId: MAP, groups: [FOG] } })).status).toBe(200);
    expect(database.rpc).toHaveBeenCalledExactlyOnceWith('save_map_fog', { p_map_id: MAP, p_groups: [FOG] });
    expect(database.removal).not.toHaveBeenCalled();
    for (const mapId of [VIEW, id(99)]) expect((await ask(PUT, { body: { mapId, groups: [FOG] } })).status).toBe(404);
    expect((await ask(PUT, { campaign: id(9), body: { mapId: MAP, groups: [FOG] } })).status).toBe(404);
    for (const body of [{ mapId: MAP }, { mapId: MAP, groups: [] }, { mapId: 'x', groups: [FOG] }, { mapId: MAP, groups: [FOG], title: 'Cellar' }]) expect((await ask(PUT, { body })).status).toBe(400);
    expect(database.rpc).toHaveBeenCalledOnce();
    // Covered again: the pictures go now, not only at night
    await ask(PUT, { body: { mapId: MAP, groups: [{ ...FOG, seen: { files: [] } }] } });
    expect(database.removal).toHaveBeenCalledOnce();
  });

  it('answers a conflict as one, and what trying again does not change otherwise', async () => {
    const cases = [
      [{ code: '40001', details: 'revision_conflict' }, 409],
      [{ code: '23514', details: 'map_visible' }, 400],
      [{ code: '23514', details: 'map_group_gone' }, 400],
      [{ code: 'PT429', message: 'rate_limited', details: 'map_fog' }, 429],
    ] as const;
    for (const [error, status] of cases) {
      database.rpc.mockResolvedValueOnce({ error });
      const answer = await ask(PUT, { body: { mapId: MAP, groups: [FOG] } });
      expect(answer.status).toBe(status);
      expect(JSON.stringify(answer.body)).not.toMatch(/map_|Process/);
    }
  });

  it('tries once more after a deadlock, and only then calls it a conflict', async () => {
    const deadlock = { error: { code: '40P01', details: 'Process 1 waits' } };
    database.rpc.mockResolvedValueOnce(deadlock);
    expect((await ask(PUT, { body: { mapId: MAP, groups: [FOG] } })).status).toBe(200);
    expect(database.rpc).toHaveBeenCalledTimes(2);
    database.rpc.mockResolvedValueOnce(deadlock).mockResolvedValueOnce(deadlock);
    const answer = await ask(PUT, { body: { mapId: MAP, groups: [FOG] } });
    expect(answer.status).toBe(409);
    expect(JSON.stringify(answer.body)).not.toContain('Process');
    expect(database.rpc).toHaveBeenCalledTimes(4);
  });

  it('lifts the fog with the new version of the map', async () => {
    const content = { kind: 'map', visibility: 'gm', envelope: { v: 1, iv: base64(12), ct: base64(1024), sig: base64(3374), keyVersion: 2, revision: 3 }, grants: [] };
    expect(await ask(POST, { body: { action: 'lift', mapId: MAP, content } })).toEqual({ status: 200, body: { success: true, revision: 3 } });
    expect(database.rpc).toHaveBeenCalledExactlyOnceWith('lift_map_fog', expect.objectContaining({ p_map_id: MAP, p_campaign_id: CAMPAIGN, p_visibility: 'gm', p_revision: 3 }));
    expect(database.rpc.mock.calls[0][1]).not.toHaveProperty('p_kind');
    expect((await ask(POST, { body: { action: 'lift', mapId: VIEW, content } })).status).toBe(404);
    expect((await ask(POST, { body: { action: 'lift', mapId: MAP, content: { ...content, kind: 'note' } } })).status).toBe(400);
  });
});

describe('route of the views', () => {
  it('gives members what the database lets them read, and strangers nothing', async () => {
    database.role = 'player';
    expect(await ask(GET_VIEWS)).toEqual({ status: 200, body: { success: true, views: [{ id: VIEW, revision: 4 }] } });
    expect(await ask(GET_VIEWS, { query: `?ids=${VIEW},${OTHER_VIEW},${id(77)}` })).toEqual({ status: 200, body: { success: true, views: [{ id: VIEW, revision: 4, ...SEALED }] } });
    expect((await ask(GET_VIEWS, { query: '?ids=x' })).status).toBe(400);
    database.role = null;
    expect((await ask(GET_VIEWS)).status).toBe(404);
  });
});

describe('taking back files of a view', () => {
  it('leaves pictures of a view to the database, which knows what is in force', async () => {
    const upload = (value: number, content: string, owner = ME) => ({ object_path: file(value, owner), content_id: content, subject_id: CAMPAIGN });
    // Of two views, of a saved map, of another DM, of a map that was never saved
    database.tables.media_objects = [upload(11, VIEW), upload(12, VIEW), upload(13, OTHER_VIEW), upload(14, MAP), upload(15, VIEW, id(8)), upload(16, id(77))];
    const paths = [file(11), file(12), file(13), file(14), file(15, id(8)), file(16)];
    expect((await ask(DELETE_FILES, { body: { paths } })).status).toBe(200);
    expect(database.rpc).toHaveBeenCalledExactlyOnceWith('take_back_view_files', { p_campaign_id: CAMPAIGN, p_paths: [file(11), file(12), file(13)] });
    expect(database.removal).toHaveBeenCalledOnce();
    expect(database.deleted).toHaveBeenCalledExactlyOnceWith({}, 'campaign-maps', [file(16)]);
    database.rpc.mockResolvedValueOnce({ error: { code: '40P01' } });
    expect((await ask(DELETE_FILES, { body: { paths } })).status).toBe(409);
    expect(database.deleted).toHaveBeenCalledOnce();
  });
});
