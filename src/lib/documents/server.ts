/**
 * What the menu entry of the documents asks the database (plan
 * 20261221_plan_next_stage/07, phase 2). Ids only, read with the member's own
 * rights.
 */
import { allPages } from '../api/paging';
import type { createSupabaseServerClient } from '../supabase';

/** Documents this member wrote; empty when they can't be read (logged), the count is only a hint */
export async function ownDocumentIds(supabase: ReturnType<typeof createSupabaseServerClient>, campaignId: string, userId: string): Promise<string[]> {
  const rows = await allPages('documents', (from, to) =>
    supabase.from('campaign_content').select('id').eq('campaign_id', campaignId).eq('kind', 'document').eq('creator_id', userId).order('id').range(from, to),
  );
  return rows?.map((row) => row.id) ?? [];
}
