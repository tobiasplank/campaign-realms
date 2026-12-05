/**
 * Public keys of the members of a campaign, for comparing key fingerprints
 * (phase 12). Members only. Public keys are public; the response only saves
 * the client from asking for each member separately. The client never trusts
 * this list blindly: it pins what it sees (keyTrust.ts) and reports changes.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import type { MemberKeysResponse } from '../../../../lib/campaign/memberKeys';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;

  const { data: members, error } = await supabase.from('campaign_members').select('user_id, role').eq('campaign_id', campaignId);
  if (error) return contentError('loadFailed', 500, locale);
  // RLS shows the member list only to members; check the caller is among them.
  if (!(members ?? []).some((row) => row.user_id === userId)) return contentError('forbidden', 403, locale);

  const ids = (members ?? []).map((row) => row.user_id);
  const { data: profiles, error: profileError } = await supabase
    .from('profiles')
    .select('id, display_name, username, public_key_x25519, public_key_mlkem, public_key_ed25519, public_key_mldsa')
    .in('id', ids);
  if (profileError) return contentError('loadFailed', 500, locale);

  const roles = new Map((members ?? []).map((row) => [row.user_id, toCampaignRole(row.role)]));
  const body: MemberKeysResponse = {
    members: (profiles ?? []).map((row) => ({
      userId: row.id,
      name: row.display_name || row.username,
      role: roles.get(row.id) ?? null,
      publicKeys:
        row.public_key_x25519 && row.public_key_mlkem && row.public_key_ed25519 && row.public_key_mldsa
          ? {
              x25519PublicKey: row.public_key_x25519,
              mlkemPublicKey: row.public_key_mlkem,
              ed25519PublicKey: row.public_key_ed25519,
              mldsaPublicKey: row.public_key_mldsa,
            }
          : null,
    })),
  };
  return json({ success: true, ...body });
};
