/**
 * Feedback form (phase F): members send ideas, problems or praise, either
 * anonymously (no user id stored) or with contact details. Admins read them
 * in the admin console.
 *
 * POST { kind: 'idea' | 'problem' | 'praise', message, anonymous: boolean, contact? }
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull } from '../../lib/http';
import { createSupabaseServiceClient } from '../../lib/supabase';
import { parseFeedback } from '../../lib/feedback/sanitize';
import { allowReport } from '../../lib/feedback/rateLimit';
import { errorCode } from '../../lib/api/errors';

export const POST: APIRoute = async ({ locals, request }) => {
  if (!locals.user) return json({ success: false, error: 'signInRequired' }, 401);
  const input = parseFeedback(await readJsonOrNull(request));
  if (!input) return json({ success: false, error: 'invalidRequest' }, 400);
  if (!allowReport(`feedback:${locals.user.id}`, 10)) return json({ success: false, error: 'tooMany' }, 429);
  const db = createSupabaseServiceClient();
  if (!db) return json({ success: false, error: 'serviceUnavailable' }, 500);
  const { error } = await db.from('feedback_reports').insert({
    kind: input.kind,
    message: input.message,
    contact: input.contact,
    user_id: input.anonymous ? null : locals.user.id,
  });
  if (error) {
    console.error('[feedback] Storing feedback failed:', errorCode(error));
    return json({ success: false, error: 'serverError' }, 500);
  }
  return json({ success: true });
};
