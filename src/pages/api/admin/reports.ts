/**
 * Feedback and bug reports for admins (phase F).
 *
 * GET                                   both lists, newest first
 * PATCH  { type, id, status?, note? }   status 'new' | 'in_progress', admin note
 * DELETE ?type=feedback|bug&id=<uuid>   completes a report: deletes it for good
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull } from '../../../lib/http';
import { adminRequest } from '../../../lib/auth/admin';
import { getClientIp, logAdminAction } from '../../../lib/audit';
import type { AdminBugReport, AdminFeedback } from '../../../lib/feedback/admin';
import { isObject, UUID, objectWith } from '../../../lib/validate';
import { FEEDBACK_KINDS } from '../../../lib/feedback/sanitize';

const TABLES = { feedback: 'feedback_reports', bug: 'bug_reports' } as const;
type ReportType = keyof typeof TABLES;
const isType = (value: unknown): value is ReportType => value === 'feedback' || value === 'bug';

export const GET: APIRoute = async ({ locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db } = gate;
  const [feedback, bugs] = await Promise.all([
    db.from('feedback_reports').select('id, kind, message, contact, user_id, status, admin_note, created_at').order('created_at', { ascending: false }).limit(500),
    db.from('bug_reports').select('id, code, message, stack, route, version, user_agent, locale, comment, errors, status, admin_note, created_at').order('created_at', { ascending: false }).limit(500),
  ]);
  if (feedback.error || bugs.error) return json({ error: 'loadFailed' }, 500);
  const userIds = [...new Set((feedback.data ?? []).flatMap((row) => (row.user_id ? [row.user_id] : [])))];
  const usernames = new Map<string, string>();
  if (userIds.length) {
    const { data } = await db.from('profiles').select('id, username').in('id', userIds);
    for (const row of data ?? []) usernames.set(row.id, row.username ?? '');
  }
  const feedbackList: AdminFeedback[] = (feedback.data ?? []).flatMap((row): AdminFeedback[] => {
    const kind = FEEDBACK_KINDS.find((entry) => entry === row.kind);
    if (!kind) return [];
    return [
      {
        id: row.id,
        kind,
        message: row.message,
        contact: row.contact,
        username: row.user_id ? (usernames.get(row.user_id) ?? null) : null,
        status: row.status === 'in_progress' ? 'in_progress' : 'new',
        note: row.admin_note ?? '',
        createdAt: row.created_at,
      },
    ];
  });
  const bugList: AdminBugReport[] = (bugs.data ?? []).map((row) => ({
    id: row.id,
    code: row.code,
    message: row.message,
    stack: row.stack,
    route: row.route,
    version: row.version,
    userAgent: row.user_agent,
    locale: row.locale,
    comment: row.comment,
    errors: Array.isArray(row.errors) ? row.errors.flatMap((entry) => (isObject(entry) && typeof entry.message === 'string' && typeof entry.stack === 'string' ? [{ message: entry.message, stack: entry.stack }] : [])) : [],
    status: row.status === 'in_progress' ? 'in_progress' : 'new',
    note: row.admin_note ?? '',
    createdAt: row.created_at,
  }));
  return json({ feedback: feedbackList, bugs: bugList });
};

export const PATCH: APIRoute = async ({ locals, request }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db } = gate;
  const body = objectWith(await readJsonOrNull(request), ['type', 'id', 'status', 'note']);
  if (!body || !isType(body.type) || typeof body.id !== 'string' || !UUID.test(body.id)) return json({ error: 'invalidRequest' }, 400);
  const change: { status?: string; admin_note?: string | null; updated_at: string } = { updated_at: new Date().toISOString() };
  if (body.status !== undefined) {
    if (body.status !== 'new' && body.status !== 'in_progress') return json({ error: 'invalidRequest' }, 400);
    change.status = body.status;
  }
  if (body.note !== undefined) {
    if (typeof body.note !== 'string' || body.note.length > 2000) return json({ error: 'invalidRequest' }, 400);
    change.admin_note = body.note.trim() || null;
  }
  const { error } = await db.from(TABLES[body.type]).update(change).eq('id', body.id);
  if (error) return json({ error: 'saveFailed' }, 500);
  return json({ success: true });
};

export const DELETE: APIRoute = async ({ locals, request, url }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, userId } = gate;
  const type = url.searchParams.get('type');
  const id = url.searchParams.get('id') ?? '';
  if (!isType(type) || !UUID.test(id)) return json({ error: 'invalidRequest' }, 400);
  const { error } = await db.from(TABLES[type]).delete().eq('id', id);
  if (error) return json({ error: 'saveFailed' }, 500);
  await logAdminAction({ adminId: userId, action: type === 'feedback' ? 'feedback.completed' : 'bug_report.completed', targetType: 'system', targetId: id, ipAddress: getClientIp(request), client: db });
  return json({ success: true });
};
