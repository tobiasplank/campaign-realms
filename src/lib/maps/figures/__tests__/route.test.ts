/** The route of figures on maps; the rules of the database are tested in scripts/db-roles.sql */
import type { APIContext, APIRoute } from 'astro';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST, PUT } from '../../../../pages/api/campaigns/[id]/map-figures';
import { parseSaveFigures, parseSendMove } from '../wire';

const database = vi.hoisted(() => ({
  role: 'dm' as string | null,
  tables: {} as Record<string, Record<string, unknown>[]>,
  rpc: vi.fn(),
  removal: vi.fn(),
}));

vi.mock('../../../storage/removals', () => ({ startRemoval: database.removal }));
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
const [CAMPAIGN, MAP, VIEW, HEAD, MIRA, MOVE] = [1, 2, 3, 4, 5, 6].map(id);
const bytes = (length: number) => `\\x${'ab'.repeat(length)}`;
const base64 = (length: number) => Buffer.from('ab'.repeat(length), 'hex').toString('base64');
const SEALED = { iv: base64(12), ciphertext: base64(1024) };
const STROKE = { view: VIEW, group: null, revision: 2, ...SEALED, seen: null };

async function ask(route: APIRoute, { query = '', body, campaign = CAMPAIGN }: { query?: string; body?: unknown; campaign?: string } = {}) {
  const url = new URL(`https://realm.test/api/campaigns/${campaign}/x${query}`);
  const request = new Request(url, body === undefined ? {} : { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const response = await route({ url, request, params: { id: campaign }, locals: { locale: 'en' } } as unknown as APIContext);
  return { status: response.status, body: (await response.json()) as unknown };
}

const BIG = { iv: base64(12), ciphertext: base64(4096) };
const STEP = { mapId: MAP, board: { id: HEAD, revision: 2, ...BIG }, copies: [{ sheet: VIEW, fog: 2, seen: { key: 0, ...BIG } }], taken: [{ sheet: VIEW, character: MIRA, move: MOVE }], fog: null, dropMoves: false };
const SENT = { sheet: VIEW, character: MIRA, key: 0, iv: base64(12), ciphertext: base64(272) };

beforeEach(() => {
  database.role = 'dm';
  database.rpc.mockReset().mockResolvedValue({ data: MOVE, error: null });
  database.removal.mockReset();
  const moves = [{ move_id: MOVE, character_id: MIRA, key_number: 0, iv: bytes(12), ciphertext: bytes(272), moved_at: '2026-12-27T20:00:00Z' }];
  database.tables = {
    campaign_content: [{ id: MAP, campaign_id: CAMPAIGN, kind: 'map', revision: 7 }, { id: VIEW, campaign_id: CAMPAIGN, kind: 'map_view', revision: 2 }],
    campaign_map_boards: [{ id: HEAD, campaign_id: CAMPAIGN, map_id: MAP, revision: 1, iv: bytes(12), ciphertext: bytes(4096) }],
    campaign_map_fogs: [{ view_id: VIEW, campaign_id: CAMPAIGN, map_id: MAP, revision: 3, figures_revision: 2 }],
    campaign_map_figures: [{ sheet_id: VIEW, campaign_id: CAMPAIGN, key_number: 0, revision: 4, iv: bytes(12), ciphertext: bytes(4096), moves }],
  };
});

const COPY = { sheet: VIEW, key: 0, revision: 4, ...BIG, moves: [{ id: MOVE, character: MIRA, key: 0, at: '2026-12-27T20:00:00Z', iv: base64(12), ciphertext: base64(272) }] };

describe('route of the figures', () => {
  it('gives DM roles the board with every copy, and says which are shut', async () => {
    expect((await ask(GET)).body).toEqual({ success: true, boards: [{ id: HEAD, map: MAP, revision: 1, waiting: true, state: '7.2.3' }] });
    expect((await ask(GET, { query: `?map=${MAP}` })).body).toEqual({ success: true, board: { id: HEAD, revision: 1, ...BIG }, copies: [{ ...COPY, shut: true }] });
    expect((await ask(GET, { query: `?map=${id(9)}` })).body).toEqual({ success: true, board: null, copies: [] });
  });

  it('tells DM roles which map waits for a save: an open move, or a copy behind the fog', async () => {
    const waiting = async () => (await ask(GET)).body;
    const board = (more: object) => ({ success: true, boards: [{ id: HEAD, map: MAP, revision: 1, ...more }] });
    database.tables.campaign_map_fogs[0].figures_revision = 3;
    expect(await waiting()).toEqual(board({ waiting: false, state: '7.2' }));
    database.tables.campaign_map_moves = [{ sheet_id: VIEW, campaign_id: CAMPAIGN }];
    expect(await waiting()).toEqual(board({ waiting: true, state: '7.2' }));
    // A group that sees no figure has no copy, and nothing waits for that
    database.tables.campaign_map_moves = database.tables.campaign_map_figures = [];
    database.tables.campaign_map_fogs = [{ view_id: VIEW, campaign_id: CAMPAIGN, map_id: MAP, revision: 3, figures_revision: null }];
    expect(await waiting()).toEqual(board({ waiting: false, state: '7.2.3' }));
  });

  it('gives players copies alone, without a word of the fog behind them', async () => {
    database.role = 'player';
    expect((await ask(GET, { query: `?sheets=${MAP},${VIEW}` })).body).toEqual({ success: true, copies: [COPY] });
    expect([(await ask(GET)).status, (await ask(GET, { query: `?map=${MAP}` })).status, (await ask(PUT, { body: STEP })).status]).toEqual([403, 403, 403]);
    database.role = null;
    expect([(await ask(GET, { query: `?sheets=${VIEW}` })).status, (await ask(POST, { body: SENT })).status]).toEqual([404, 404]);
    expect(database.rpc).not.toHaveBeenCalled();
    database.role = 'dm';
    for (const query of ['?map=x', '?sheets=', '?sheets=x', `?map=${MAP}&sheets=${VIEW}`]) expect((await ask(GET, { query })).status).toBe(400);
  });

  it('stores a step, with a stroke or without', async () => {
    expect((await ask(PUT, { body: STEP })).status).toBe(200);
    expect(database.rpc).toHaveBeenCalledExactlyOnceWith('save_map_board', { p_map_id: MAP, p_board: STEP.board, p_copies: STEP.copies, p_taken: STEP.taken, p_drop_moves: false });
    await ask(PUT, { body: { ...STEP, fog: [{ ...STROKE, seen: { files: [] } }], dropMoves: true } });
    expect(database.rpc).toHaveBeenLastCalledWith('save_map_board', expect.objectContaining({ p_fog: [{ ...STROKE, seen: { files: [] } }], p_drop_moves: true }));
    expect(database.removal).toHaveBeenCalledOnce();
    expect((await ask(PUT, { body: { ...STEP, mapId: id(9) } })).status).toBe(404);
  });

  it('tries again after two saves waited for each other, and answers a conflict as one', async () => {
    database.rpc.mockResolvedValueOnce({ error: { code: '40P01' } });
    expect((await ask(PUT, { body: STEP })).status).toBe(200);
    database.rpc.mockReset().mockResolvedValue({ error: { code: '40P01', details: 'Process 1 waits' } });
    expect((await ask(PUT, { body: STEP })).status).toBe(409);
    expect((await ask(POST, { body: SENT })).status).toBe(409);
    expect(database.rpc).toHaveBeenCalledTimes(4);
    for (const [error, status] of [[{ code: '40001', details: 'open_moves' }, 409], [{ code: '40001', details: 'moves_changed' }, 409], [{ code: '42501' }, 403], [{ code: 'PT429', message: 'rate_limited', details: 'map_move' }, 429]] as const) {
      database.rpc.mockResolvedValueOnce({ error });
      const answer = await ask(POST, { body: SENT });
      expect(answer.status).toBe(status);
      expect(JSON.stringify(answer.body)).not.toMatch(/map_|moves_|open_/);
    }
  });

  it('passes a player\'s move on and answers its id', async () => {
    database.role = 'player';
    expect(await ask(POST, { body: SENT })).toEqual({ status: 200, body: { success: true, move: MOVE } });
    expect(database.rpc).toHaveBeenCalledExactlyOnceWith('move_map_figure', { p_sheet_id: VIEW, p_character_id: MIRA, p_key_number: 0, p_iv: bytes(12), p_ciphertext: bytes(272) });
    expect((await ask(POST, { body: { ...SENT, x: 5 } })).status).toBe(400);
  });
});

describe('what comes from outside', () => {
  it('is a step or nothing', () => {
    expect(parseSaveFigures(STEP)).toEqual(STEP);
    const [copy] = STEP.copies;
    for (const seen of [null, {}]) expect(parseSaveFigures({ ...STEP, copies: [{ ...copy, seen }] })).not.toBeNull();
    for (const bad of [
      { taken: null }, { taken: undefined }, { taken: [{ sheet: VIEW, character: MIRA }] }, { taken: [{ ...STEP.taken[0], x: 1 }] }, { taken: Array.from({ length: 501 }, () => STEP.taken[0]) },
      { copies: [] }, { copies: [copy, copy] }, { copies: Array.from({ length: 13 }, (_, n) => ({ ...copy, sheet: id(n) })) }, ...[{ ...copy, fog: 0 }, { ...copy, seen: undefined }, { ...copy, seen: { key: 0 } }, { ...copy, seen: { key: -1, ...BIG } }, { ...copy, seen: { key: 0, ...SEALED } }, { ...copy, count: 3 }].map((one) => ({ copies: [one] })),
      { board: { ...STEP.board, revision: 0 } }, { board: { id: HEAD, revision: 2 } }, { board: { ...STEP.board, ...SEALED } }, { board: { ...STEP.board, map: MAP } }, { fog: [] }, { fog: undefined }, { dropMoves: 1 }, { mapId: 'x' }, { more: 1 },
    ]) expect(parseSaveFigures({ ...STEP, ...bad })).toBeNull();
  });

  it('is a move or nothing', () => {
    expect(parseSendMove(SENT)).toEqual(SENT);
    for (const bad of [{ sheet: 'x' }, { character: null }, { key: 1.5 }, { ciphertext: base64(256) }, { iv: base64(11) }, { x: 1 }]) expect(parseSendMove({ ...SENT, ...bad })).toBeNull();
  });
});
