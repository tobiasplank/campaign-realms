/**
 * Player management (plan section 7.11): what the server can tell without
 * decrypting. The ribbon counter adds party requests and completed
 * characters whose current sheet revision has no approval. The real
 * approval state (signature and hash) is checked in the browser.
 */
import type { createSupabaseServerClient } from '../supabase';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

export async function countPlayerAttention(supabase: ServerClient, campaignId: string): Promise<number> {
  const [{ count: requests }, { data: characters }] = await Promise.all([
    supabase.from('campaign_party_members').select('party_id', { count: 'exact', head: true }).eq('campaign_id', campaignId).eq('status', 'requested'),
    supabase.from('characters').select('id, key_version').eq('campaign_id', campaignId).eq('status', 'complete'),
  ]);
  const ids = (characters ?? []).map((character) => character.id);
  if (ids.length === 0) return requests ?? 0;
  const [{ data: sheets }, { data: approvals }] = await Promise.all([
    supabase.from('character_sections').select('character_id, key_version, revision').eq('section', 'sheet').in('character_id', ids),
    supabase.from('character_approvals').select('character_id, key_version, revision').in('character_id', ids),
  ]);
  const keyVersion = new Map((characters ?? []).map((character) => [character.id, character.key_version]));
  let unapproved = 0;
  for (const sheet of sheets ?? []) {
    if (keyVersion.get(sheet.character_id) !== sheet.key_version) continue;
    const approved = (approvals ?? []).some(
      (row) => row.character_id === sheet.character_id && row.key_version === sheet.key_version && row.revision === sheet.revision,
    );
    if (!approved) unapproved += 1;
  }
  return (requests ?? 0) + unapproved;
}
