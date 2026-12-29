/**
 * Figures on maps (plan 20261227_plan_map_figures.md, section 5). The head of
 * a board is ordinary content of kind `map_board`.
 *
 * GET               { boards: [{ id, map, revision, waiting, state }] } of all maps, DM
 *                   roles; `waiting`: players' moves nobody has taken over
 *                   yet, or a copy made for another fog than the one in force;
 *                   `state`: another one when keys, picture or fog changed
 * GET ?map=<id>     { board, copies } of one map, DM roles: `board` null while
 *                   it has no figures, `copies` with the players' moves on them
 * GET ?sheets=<a,b> { copies } the caller may read, maps without fog and views
 *                   alike; ids that don't exist or aren't theirs are missing
 * PUT  { mapId, board, copies, taken, fog, dropMoves }  stores one step, with
 *                   a stroke of the fog or without; 409 when it was made from
 *                   an older state
 * POST { sheet, character, key, iv, ciphertext }  a player's own move
 *
 * The database checks role, owner and state again. Copies and moves come from
 * one statement, so they belong to one moment.
 */
import type { APIRoute } from 'astro';
import { againAfterDeadlock } from '../../../../lib/api/errors';
import { allPages } from '../../../../lib/api/paging';
import { contentError, contentRequest, contentWriteError, type ContentRequest } from '../../../../lib/campaignContent/server';
import { base64ToBytea, byteaToBase64 } from '../../../../lib/characters/wire';
import { json, readJsonBody, readJsonObject } from '../../../../lib/http';
import { parseSaveFigures, parseSendMove, FIGURES_BODY_BYTES, MOVE_BODY_BYTES, SAVE_FIGURES_KEYS } from '../../../../lib/maps/figures/wire';
import { parseViewIds } from '../../../../lib/maps/fog/wire';
import { refuseOtherMaps, refuseOthers, refuseStrangers } from '../../../../lib/maps/server';
import { startRemoval } from '../../../../lib/storage/removals';
import { isUuid } from '../../../../lib/validate';

/** Copies with their moves, null when they can't be loaded */
async function copiesOf({ supabase, campaignId }: ContentRequest, sheets: readonly string[]) {
  const { data, error } = await supabase
    .from('campaign_map_figures')
    .select('sheet_id, key_number, revision, iv, ciphertext, moves:campaign_map_moves(move_id, character_id, key_number, iv, ciphertext, moved_at)')
    .eq('campaign_id', campaignId)
    .in('sheet_id', [...sheets])
    .order('sheet_id');
  if (error) return null;
  return data.map(({ sheet_id, key_number, revision, iv, ciphertext, moves }) => ({
    sheet: sheet_id,
    key: key_number,
    revision,
    iv: byteaToBase64(iv),
    ciphertext: byteaToBase64(ciphertext),
    moves: moves.map((move) => ({ id: move.move_id, character: move.character_id, key: move.key_number, at: move.moved_at, iv: byteaToBase64(move.iv), ciphertext: byteaToBase64(move.ciphertext) })),
  }));
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const [mapId, wanted] = [context.url.searchParams.get('map'), context.url.searchParams.get('sheets')];
  const sheets = wanted === null ? null : parseViewIds(wanted);
  if ((wanted !== null && (!sheets || mapId !== null)) || (mapId !== null && !isUuid(mapId))) return contentError('invalidRequest', 400, locale);
  const refusal = sheets ? await refuseStrangers(request) : await refuseOthers(request);
  if (refusal) return refusal;
  if (sheets) {
    const copies = await copiesOf(request, sheets);
    return copies ? json({ success: true, copies }) : contentError('loadFailed', 500, locale);
  }
  if (mapId === null) {
    const rows = await allPages('map-figures', (from, to) => supabase.from('campaign_map_boards').select('id, map_id, revision').eq('campaign_id', campaignId).order('id').range(from, to));
    if (!rows) return contentError('loadFailed', 500, locale);
    if (rows.length === 0) return json({ success: true, boards: [] });
    const [moves, fogs, copies, contents] = await Promise.all([
      allPages('map-figures', (from, to) => supabase.from('campaign_map_moves').select('sheet_id').eq('campaign_id', campaignId).order('move_id').range(from, to)),
      allPages('map-figures', (from, to) => supabase.from('campaign_map_fogs').select('view_id, map_id, revision, figures_revision').eq('campaign_id', campaignId).order('view_id').range(from, to)),
      allPages('map-figures', (from, to) => supabase.from('campaign_map_figures').select('sheet_id').eq('campaign_id', campaignId).order('sheet_id').range(from, to)),
      allPages('map-figures', (from, to) => supabase.from('campaign_content').select('id, revision').eq('campaign_id', campaignId).in('kind', ['map', 'map_view']).order('id').range(from, to)),
    ]);
    if (!moves || !fogs || !copies || !contents) return contentError('loadFailed', 500, locale);
    const [moved, copied, changes] = [new Set(moves.map(({ sheet_id }) => sheet_id)), new Set(copies.map(({ sheet_id }) => sheet_id)), new Map(contents.map(({ id, revision }) => [id, revision]))];
    return json({
      success: true,
      boards: rows.map(({ id, map_id, revision }) => {
        const own = fogs.filter((fog) => fog.map_id === map_id);
        // Where a group sees no figure there is no copy, which is as it should be
        const behind = own.filter((fog) => fog.revision !== fog.figures_revision);
        const waiting = moved.has(map_id) || own.some(({ view_id }) => moved.has(view_id)) || behind.some(({ view_id }) => copied.has(view_id));
        // A new picture or key of the map or a view, and fog that was stored without looking at the figures
        const state = [changes.get(map_id) ?? 0, ...own.map(({ view_id }) => changes.get(view_id) ?? 0), ...behind.map(({ revision: fog }) => fog)].join('.');
        return { id, map: map_id, revision, waiting, state };
      }),
    });
  }
  // The board first: whatever changes after it brings another one, and the save finds out
  const { data: board, error } = await supabase.from('campaign_map_boards').select('id, revision, iv, ciphertext').eq('campaign_id', campaignId).eq('map_id', mapId).maybeSingle();
  if (error) return contentError('loadFailed', 500, locale);
  if (!board) return json({ success: true, board: null, copies: [] });
  const { data: fogs, error: fogError } = await supabase.from('campaign_map_fogs').select('view_id, revision, figures_revision').eq('campaign_id', campaignId).eq('map_id', mapId);
  const copies = fogError ? null : await copiesOf(request, [mapId, ...fogs.map(({ view_id }) => view_id)]);
  if (!fogs || !copies) return contentError('loadFailed', 500, locale);
  const shut = new Set(fogs.filter(({ revision, figures_revision }) => revision !== figures_revision).map(({ view_id }) => view_id));
  return json({
    success: true,
    board: { id: board.id, revision: board.revision, iv: byteaToBase64(board.iv), ciphertext: byteaToBase64(board.ciphertext) },
    copies: copies.map((copy) => ({ ...copy, shut: shut.has(copy.sheet) })),
  });
};

export const PUT: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  // Before the large body is read
  const refusal = await refuseOthers(request);
  if (refusal) return refusal;
  const body = await readJsonObject(context.request, SAVE_FIGURES_KEYS, FIGURES_BODY_BYTES);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const step = parseSaveFigures(body.value);
  if (!step) return contentError('invalidRequest', 400, locale);
  const missing = await refuseOtherMaps(request, step.mapId);
  if (missing) return missing;
  const { mapId, board, copies, taken, fog, dropMoves } = step;
  const { error } = await againAfterDeadlock(() =>
    supabase.rpc('save_map_board', {
      p_map_id: mapId,
      p_board: { ...board },
      p_copies: copies.map(({ seen, ...copy }) => ({ ...copy, seen: seen && { ...seen } })),
      p_taken: taken.map((move) => ({ ...move })),
      ...(fog ? { p_fog: fog.map(({ seen, ...group }) => ({ ...group, seen: seen && { ...seen } })) } : {}),
      p_drop_moves: dropMoves,
    }),
  );
  if (error) return contentWriteError(error, locale);
  // Pictures of areas that were covered again
  if (fog?.some(({ seen }) => seen !== null)) startRemoval();
  return json({ success: true });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const refusal = await refuseStrangers(request);
  if (refusal) return refusal;
  const body = await readJsonBody(context.request, MOVE_BODY_BYTES);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const move = parseSendMove(body.value);
  if (!move) return contentError('invalidRequest', 400, locale);
  const { data, error } = await againAfterDeadlock(() => supabase.rpc('move_map_figure', { p_sheet_id: move.sheet, p_character_id: move.character, p_key_number: move.key, p_iv: base64ToBytea(move.iv), p_ciphertext: base64ToBytea(move.ciphertext) }));
  return error ? contentWriteError(error, locale) : json({ success: true, move: data });
};
