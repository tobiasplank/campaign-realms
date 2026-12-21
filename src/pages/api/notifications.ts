/**
 * In-app notifications of the signed-in user (phase 13).
 *
 * GET  /api/notifications           -> { items, unread }
 * POST /api/notifications { ids }   -> marks these read
 * POST /api/notifications { all }   -> marks all read
 * DELETE /api/notifications { ids }         -> removes these
 * DELETE /api/notifications { all, until }  -> removes all created up to `until`
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject, readJsonOrNull } from '../../lib/http';
import { loadNotifications } from '../../lib/notifications/server';
import { CLEAR_KEYS, parseClear, parseMarkRead } from '../../lib/notifications/model';
import { errorCode } from '../../lib/api/errors';

export const GET: APIRoute = async ({ locals }) => {
  const { data: { user } } = await locals.supabase.auth.getUser();
  if (!user) return json({ error: 'unauthenticated' }, 401);
  try {
    return json(await loadNotifications(locals.supabase, user.id));
  } catch (error) {
    console.error('[notifications] Loading failed:', errorCode(error));
    return json({ error: 'failed' }, 500);
  }
};

export const POST: APIRoute = async ({ locals, request }) => {
  const { data: { user } } = await locals.supabase.auth.getUser();
  if (!user) return json({ error: 'unauthenticated' }, 401);
  const target = parseMarkRead(await readJsonOrNull(request));
  if (!target) return json({ error: 'invalidRequest' }, 400);

  let query = locals.supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', user.id).is('read_at', null);
  if ('ids' in target) query = query.in('id', target.ids);
  const { error } = await query;
  if (error) {
    console.error('[notifications] Marking read failed:', errorCode(error));
    return json({ error: 'failed' }, 500);
  }
  return json({ success: true });
};

export const DELETE: APIRoute = async ({ locals, request }) => {
  const { data: { user } } = await locals.supabase.auth.getUser();
  if (!user) return json({ error: 'unauthenticated' }, 401);
  const body = await readJsonObject(request, CLEAR_KEYS);
  const target = body.ok ? parseClear(body.value) : null;
  if (!target) return json({ error: 'invalidRequest' }, body.ok ? 400 : body.status);

  // RLS ("Users delete their notifications") limits this to the user's own rows as well
  let query = locals.supabase.from('notifications').delete().eq('user_id', user.id);
  query = 'ids' in target ? query.in('id', target.ids) : query.lte('created_at', target.until);
  const { error } = await query;
  if (error) {
    console.error('[notifications] Removing failed:', errorCode(error));
    return json({ error: 'failed' }, 500);
  }
  return json({ success: true });
};
