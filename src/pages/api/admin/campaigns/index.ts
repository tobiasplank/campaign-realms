/**
 * GET /api/admin/campaigns?q=: campaigns whose title contains the words (at
 * most 100) with owner, seats and storage, for platform admins (plaintext
 * metadata only, [SEC-1]).
 */
import type { APIRoute } from 'astro';
import { loadAdminCampaigns } from '../../../../lib/admin/lists';
import { apiError } from '../../../../lib/api/errors';
import { adminRequest } from '../../../../lib/auth/admin';
import { json } from '../../../../lib/http';

export const GET: APIRoute = async ({ locals, url }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const campaigns = await loadAdminCampaigns(gate.db, url.searchParams.get('q')?.trim() ?? '');
  return campaigns ? json({ success: true, campaigns }) : apiError(gate.locale, 'api.admin.loadFailed', 500);
};
