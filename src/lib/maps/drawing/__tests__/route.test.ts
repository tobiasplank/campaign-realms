import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST, PUT } from '../../../../pages/api/campaigns/[id]/map-drawings';
import { idOf } from './examples';

/** Answers of the database by table, and what was asked of it */
const database = vi.hoisted(() => ({
  role: 'dm' as string | null,
  tables: {} as Record<string, Record<string, unknown>[]>,
  rpc: vi.fn(),
}));

vi.mock('../../../supabase', () => ({
  createSupabaseServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: '00000000-0000-4000-8000-0000000000aa' } } }) },
    from: (table: string) => {
      let rows = table === 'campaign_members' ? (database.role ? [{ role: database.role }] : []) : (database.tables[table] ?? []);
      const query = {
        select: () => query,
        order: () => query,
        not: () => query,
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

const [CAMPAIGN, DRAWING, MAP] = [idOf(1), idOf(2), idOf(3)];
const bytes = (length: number) => `\\x${'ab'.repeat(length)}`;
const base64 = (length: number) => Buffer.from('ab'.repeat(length), 'hex').toString('base64');
const PIECE = { slot: 0, revision: 1, iv: base64(12), ciphertext: base64(1024) };

async function ask(route: typeof GET, { query = '', body, campaign = CAMPAIGN }: { query?: string; body?: unknown; campaign?: string } = {}) {
  const url = new URL(`https://realm.test/api/campaigns/${campaign}/map-drawings${query}`);
  const request = new Request(url, body === undefined ? {} : { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const response = await route({ url, request, params: { id: campaign }, locals: { locale: 'en' } } as unknown as APIContext);
  return { status: response.status, body: (await response.json()) as unknown };
}

describe('route of drawn maps', () => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.stubEnv('MAP_DRAWING_CAMPAIGNS', 'abcdefghjk');
    database.role = 'dm';
    database.rpc.mockReset().mockResolvedValue({ error: null });
    database.tables = {
      campaigns: [{ id: CAMPAIGN, public_id: 'abcdefghjk' }, { id: idOf(9), public_id: 'abcdefghjk' }],
      campaign_map_drawings: [{ id: DRAWING, campaign_id: CAMPAIGN, map_id: MAP }],
      campaign_map_pieces: [0, 1].map((slot) => ({ drawing_id: DRAWING, campaign_id: CAMPAIGN, slot, revision: slot + 3, iv: bytes(12), ciphertext: bytes(1024) })),
    };
  });

  it('lists drawings and gives the pieces the browser does not have', async () => {
    expect(await ask(GET)).toEqual({ status: 200, body: { success: true, drawings: [{ id: DRAWING, mapId: MAP }] } });
    expect(await ask(GET, { query: `?drawing=${DRAWING}&known=3,2` })).toEqual({ status: 200, body: { success: true, pieces: [{ ...PIECE, slot: 1, revision: 4 }] } });
    expect((await ask(GET, { query: `?drawing=${DRAWING}&piece=0` })).body).toEqual({ success: true, pieces: [{ ...PIECE, revision: 3 }] });
    expect((await ask(GET, { query: `?drawing=${DRAWING}&piece=1` })).status).toBe(400);
    expect((await ask(GET, { query: `?drawing=${DRAWING}&known=3,4` })).body).toEqual({ success: true, pieces: [] });
  });

  it.each([['player', 403], ['guest', 403], [null, 404]] as const)('gives a %s nothing', async (role, status) => {
    database.role = role;
    const answers = [await ask(GET), await ask(GET, { query: `?drawing=${DRAWING}` }), await ask(PUT, { body: { drawingId: DRAWING, pieces: [PIECE] } }), await ask(POST, { body: { action: 'copy', drawingId: DRAWING } })];
    expect(answers.map((answer) => answer.status)).toEqual([status, status, status, status]);
    expect(database.rpc).not.toHaveBeenCalled();
  });

  it('counts the files of finished maps and those older than a day', async () => {
    const file = (map: string, hours: number) => ({ content_id: map, created_at: new Date(Date.now() - hours * 3_600_000).toISOString() });
    database.tables.media_objects = [file(MAP, 30), file(MAP, 25), file(MAP, 1), file(idOf(8), 99)];
    expect(await ask(GET, { query: '?files=1' })).toEqual({ status: 200, body: { success: true, files: [{ id: DRAWING, mapId: MAP, files: 3, old: 2 }] } });
    database.role = 'player';
    expect((await ask(GET, { query: '?files=1' })).status).toBe(403);
  });

  it('answers nobody in a campaign that may not draw', async () => {
    for (const setting of ['', '0123456789']) {
      vi.stubEnv('MAP_DRAWING_CAMPAIGNS', setting);
      const answers = [await ask(GET), await ask(GET, { query: '?files=1' }), await ask(GET, { query: `?drawing=${DRAWING}` }), await ask(PUT, { body: { drawingId: DRAWING, pieces: [PIECE] } }), await ask(POST, { body: { action: 'copy', drawingId: DRAWING } })];
      expect(answers.map((answer) => answer.status)).toEqual([403, 403, 403, 403, 403]);
      expect(answers[0].body).toMatchObject({ error: expect.stringContaining('not enabled for this campaign') });
    }
    expect(database.rpc).not.toHaveBeenCalled();
  });

  it('stores pieces only of a drawing of this campaign', async () => {
    expect((await ask(PUT, { body: { drawingId: DRAWING, pieces: [PIECE] } })).status).toBe(200);
    expect(database.rpc).toHaveBeenCalledExactlyOnceWith('save_map_pieces', { p_drawing_id: DRAWING, p_pieces: [PIECE] });
    expect((await ask(PUT, { campaign: idOf(9), body: { drawingId: DRAWING, pieces: [PIECE] } })).status).toBe(404);
    expect((await ask(GET, { campaign: idOf(9), query: `?drawing=${DRAWING}` })).status).toBe(404);
    for (const body of [{ drawingId: DRAWING }, { drawingId: 'x', pieces: [PIECE] }, { drawingId: DRAWING, pieces: [PIECE, PIECE] }, { drawingId: DRAWING, pieces: [PIECE], title: 'Cellar' }]) expect((await ask(PUT, { body })).status).toBe(400);
    expect(database.rpc).toHaveBeenCalledOnce();
  });

  it('refuses for good in an archived campaign', async () => {
    database.rpc.mockResolvedValue({ error: { code: '23514', details: 'campaign_inactive' } });
    expect((await ask(PUT, { body: { drawingId: DRAWING, pieces: [PIECE] } })).status).toBe(403);
    expect((await ask(POST, { body: { action: 'copy', drawingId: DRAWING } })).status).toBe(403);
  });

  it('answers a conflict whatever the database calls it', async () => {
    const link = { action: 'link', drawingId: DRAWING, mapId: MAP };
    for (const error of [{ code: '40001', details: 'revision_conflict' }, { code: '23505', details: 'Key (map_id) exists' }, { code: '40P01', details: 'Process 1 waits' }]) {
      database.rpc.mockResolvedValueOnce({ error });
      const { status, body } = await ask(POST, { body: link });
      expect(status).toBe(409);
      expect(JSON.stringify(body)).not.toMatch(/map_id|Process/);
    }
    expect((await ask(POST, { body: link })).status).toBe(200);
    expect(database.rpc).toHaveBeenLastCalledWith('link_map_drawing', { p_drawing_id: DRAWING, p_map_id: MAP });
  });

  it('deletes replaced files only of the map this drawing made', async () => {
    const [keep, replaced] = [[`${idOf(8)}/${idOf(1)}.bin`], [`${idOf(8)}/${idOf(2)}.bin`]];
    const tidy = { action: 'tidy', drawingId: DRAWING, mapId: MAP, revision: 4, keep, replaced };
    expect((await ask(POST, { body: { ...tidy, mapId: idOf(7) } })).status).toBe(404);
    database.role = 'player';
    expect((await ask(POST, { body: tidy })).status).toBe(403);
    expect(database.rpc).not.toHaveBeenCalled();
    database.role = 'dm';
    expect((await ask(POST, { body: tidy })).status).toBe(200);
    expect(database.rpc).toHaveBeenCalledExactlyOnceWith('tidy_map_files', { p_map_id: MAP, p_revision: 4, p_keep: keep, p_replaced: replaced });
  });
});
