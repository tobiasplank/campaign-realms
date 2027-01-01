/**
 * /api/admin/users/closing: accounts being deleted, for platform admins (plan
 * documentation/20261225_plan_account_deletion.md).
 *
 * GET             every account on its way out with its deadlines and how many
 *                 contributions still wait; numbers only. And whether the nightly
 *                 backup stays away
 * POST `{ userId }` takes a deletion back, within the first hour or so
 */
import type { APIRoute } from 'astro';
import { adminRequest } from '../../../../lib/auth/admin';
import { againAfterDeadlock, apiError, logApiError } from '../../../../lib/api/errors';
import { getClientIp, logAdminAction } from '../../../../lib/audit';
import { missingBackup, readLastBackup } from '../../../../lib/closing/backup';
import { deletionListFile } from '../../../../lib/closing/list';
import { closingAlarms, listAlarms, readClosing } from '../../../../lib/closing/watch';
import { json, readJsonObject } from '../../../../lib/http';
import { isUuid } from '../../../../lib/validate';

export const GET: APIRoute = async ({ locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const closing = await readClosing(gate.db);
  if (!closing) return apiError(gate.locale, 'closing.errors.loadFailed', 500);
  const open = closing.accounts.filter((account) => !account.deletedAt).map((account) => account.id);
  const { data, error } = open.length ? await gate.db.from('profiles').select('id, username').in('id', open) : { data: [], error: null };
  if (error) return apiError(gate.locale, 'closing.errors.loadFailed', 500);
  const now = Date.now();
  const last = await readLastBackup(gate.db, now).catch((err: unknown) => {
    logApiError('closing', 'Reading the last backup failed', err);
    return null;
  });
  if (last === null) return apiError(gate.locale, 'closing.errors.loadFailed', 500);
  const names = new Map(data.map((row) => [row.id, row.username]));
  return json({
    success: true,
    accounts: closing.accounts.map((account) => ({ ...account, name: names.get(account.id) ?? null })),
    checkedAt: closing.checkedAt,
    alarms: closingAlarms(closing.accounts, closing.checkedAt, now, await listAlarms(closing.accounts, deletionListFile(), now)),
    backup: missingBackup(last, now),
  });
};

export const POST: APIRoute = async ({ request, locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const body = await readJsonObject(request, ['userId']);
  const userId = body.ok ? body.value.userId : null;
  if (!isUuid(userId)) return apiError(gate.locale, 'api.invalidRequest', body.ok ? 400 : body.status);
  const { error } = await againAfterDeadlock(() => gate.db.rpc('reopen_account', { p_user_id: userId }));
  if (error?.details === 'no_account') return apiError(gate.locale, 'closing.errors.tooLate', 409);
  if (error) {
    logApiError('closing', 'Taking a deletion back failed', error);
    return apiError(gate.locale, 'closing.errors.failed', 500);
  }
  await logAdminAction({ adminId: gate.userId, action: 'account_reopened', targetType: 'user', targetId: userId, metadata: {}, ipAddress: getClientIp(request), client: gate.db });
  return json({ success: true });
};
