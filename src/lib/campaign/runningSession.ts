/**
 * Server read of the running session for the campaign pages. Asked a second
 * time when the first answer is missing, because "no session" hides the timer
 * and the way into the fight from everyone at the table.
 */
import type { createSupabaseServerClient } from '../supabase';
import { logApiError } from '../api/errors';
import type { RunningSession } from './sessionTimer';

export async function loadRunningSession(supabase: ReturnType<typeof createSupabaseServerClient>, campaignId: string): Promise<RunningSession | null> {
  const ask = () => supabase.from('campaign_sessions').select('id, started_at, planned_end_at').eq('campaign_id', campaignId).is('ended_at', null).maybeSingle();
  let { data, error } = await ask();
  if (error) ({ data, error } = await ask());
  if (error) logApiError('sessions', 'Loading the running session failed', error);
  return data && { id: data.id, startedAt: data.started_at, plannedEndAt: data.planned_end_at };
}
