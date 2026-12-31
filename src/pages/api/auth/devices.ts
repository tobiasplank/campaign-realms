/**
 * DELETE /api/auth/devices { id }: signs out one other device of the account
 * (accountDevices.ts). This device signs out with the button in the menu, which also
 * clears its cookies. The account's live connections close; those that still
 * count come back by themselves.
 */
import type { APIRoute } from 'astro';
import { apiError } from '../../../lib/api/errors';
import { endDevice } from '../../../lib/auth/accountDevices';
import { noteEvent } from '../../../lib/auth/accountEvents';
import { sessionIdOf } from '../../../lib/auth/confirmedSessions';
import { json, readJsonObject } from '../../../lib/http';
import { closeStreamsOf } from '../../../lib/realtime/openStreams';
import { isUuid } from '../../../lib/validate';

export const DELETE: APIRoute = async (context) => {
  const { locals, request } = context;
  if (!locals.user) return apiError(locals.locale, 'api.unauthenticated', 401);
  const body = await readJsonObject(request, ['id']);
  const id = body.ok ? body.value.id : null;
  if (!isUuid(id)) return apiError(locals.locale, 'api.invalidRequest', 400);
  const { data: stored } = await locals.supabase.auth.getSession();
  const own = sessionIdOf(stored.session?.access_token);
  if (!own) return apiError(locals.locale, 'api.serverError', 503);
  if (id === own) return apiError(locals.locale, 'api.invalidRequest', 400);
  const ended = await endDevice(locals.user.id, id);
  if (ended === null) return apiError(locals.locale, 'api.serverError', 503);
  // Already gone is what the member wanted
  if (ended) {
    closeStreamsOf(locals.user.id);
    await noteEvent(context, locals.user.id, 'deviceSignedOut');
  }
  return json({ success: true });
};
