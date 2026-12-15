/** Loads the premade character templates for pages (phase 12) */
import type { createSupabaseServerClient } from '../supabase';
import { logApiError } from '../api/errors';
import { parsePremade, type PremadeCharacter } from './premade';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

export async function loadPremades(supabase: ServerClient): Promise<PremadeCharacter[]> {
  const { data, error } = await supabase.from('premade_characters').select('slug, name, summary, story, build').order('sort_order').order('slug');
  if (error) {
    logApiError('premade', 'Loading templates failed', error);
    return [];
  }
  return (data ?? []).map(parsePremade).filter((entry): entry is PremadeCharacter => entry !== null);
}

export async function loadPremade(supabase: ServerClient, slug: string | null): Promise<PremadeCharacter | null> {
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 64) return null;
  const { data, error } = await supabase.from('premade_characters').select('slug, name, summary, story, build').eq('slug', slug).maybeSingle();
  if (error || !data) return null;
  return parsePremade(data);
}
