/**
 * Bug reports (phase F): sanitized error data from the "Report bug" dialog.
 * Signed-in members only (spam protection), but nothing identifies them:
 * no user id, no content, and the server sanitizes everything again
 * (src/lib/feedback/sanitize.ts).
 *
 * POST BugReportInput
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../lib/http';
import { createSupabaseServiceClient } from '../../lib/supabase';
import { sanitizeBugReport } from '../../lib/feedback/sanitize';
import { allowReport } from '../../lib/feedback/rateLimit';
import { errorCode } from '../../lib/api/errors';

const MAX_BODY = 64 * 1024;

export const POST: APIRoute = async ({ locals, request }) => {
  if (!locals.user) return json({ success: false, error: 'signInRequired' }, 401);
  const body = await readJsonBody(request, MAX_BODY);
  if (!body.ok) return json({ success: false, error: 'invalidRequest' }, body.status);
  const report = sanitizeBugReport(body.value);
  if (!report) return json({ success: false, error: 'invalidRequest' }, 400);
  if (!allowReport(`bug:${locals.user.id}`, 20)) return json({ success: false, error: 'tooMany' }, 429);
  const db = createSupabaseServiceClient();
  if (!db) return json({ success: false, error: 'serviceUnavailable' }, 500);
  const { error } = await db.from('bug_reports').insert({
    code: report.code,
    message: report.message,
    stack: report.stack,
    route: report.route,
    version: report.version,
    user_agent: report.userAgent,
    locale: report.locale,
    comment: report.comment,
    errors: report.errors.map((entry) => ({ message: entry.message, stack: entry.stack })),
  });
  if (error) {
    console.error('[bug-reports] Storing a report failed:', errorCode(error));
    return json({ success: false, error: 'serverError' }, 500);
  }
  return json({ success: true });
};
