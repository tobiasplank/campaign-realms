/**
 * GET /api/admin/audit-logs?filter=&before=: a page of the admin log in words
 * of the reader's language, for platform admins (src/lib/admin/auditServer.ts).
 */
import type { APIRoute } from 'astro';
import { loadAuditPage, parseAuditCursor } from '../../../lib/admin/auditServer';
import { AUDIT_FILTERS } from '../../../lib/admin/auditText';
import { apiError } from '../../../lib/api/errors';
import { adminRequest } from '../../../lib/auth/admin';
import { json } from '../../../lib/http';
import { isOneOf } from '../../../lib/validate';

export const GET: APIRoute = async ({ locals, url }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const filter = url.searchParams.get('filter') ?? 'all';
  const start = url.searchParams.get('before');
  const before = start === null ? null : parseAuditCursor(start);
  if (!isOneOf(AUDIT_FILTERS, filter) || (start !== null && !before)) return apiError(gate.locale, 'api.invalidRequest', 400);
  const page = await loadAuditPage(gate.db, { filter, before }, locals.t, gate.locale);
  return page ? json({ success: true, ...page }) : apiError(gate.locale, 'api.admin.loadFailed', 500);
};
