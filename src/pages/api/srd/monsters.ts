/**
 * Names and list facts of every SRD monster, for picking the stat block of
 * a companion on the character page. Names keep every language, so the
 * search finds a creature in any of them. The stat block itself comes from
 * /api/srd/monster/<slug>.
 *
 * GET /api/srd/monsters
 */
import type { APIRoute } from 'astro';
import { t, resolveLocale } from '../../../i18n';
import { json } from '../../../lib/http';
import { createSupabaseServerClient } from '../../../lib/supabase';
import { isSlug, parseSrdLocalizedText, SRD_RULESET } from '../../../lib/srd/content';
import { CREATURE_TYPES } from '../../../lib/srd/schema';
import type { Json } from '../../../types/supabase.generated';
import type { MonsterIndexEntry } from '../../../lib/companions/creatures';

interface Row {
  slug: string;
  name: Json;
  challenge_rating: number | string;
  creature_type: Json;
}

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: t('srdEntry.errors.signInRequired', {}, locale) }, 401);

  const { data, error } = await supabase
    .from('monsters')
    .select('slug, name, challenge_rating, creature_type:data->creatureType')
    .eq('ruleset', SRD_RULESET)
    .order('slug');
  if (error) {
    console.error('[srd] Loading the monster index failed:', error.code, error.message);
    return json({ success: false, error: t('srdEntry.errors.loadFailed', {}, locale) }, 500);
  }
  const monsters = ((data ?? []) as unknown as Row[]).flatMap((row): MonsterIndexEntry[] => {
    const name = parseSrdLocalizedText(row.name);
    const challengeRating = Number(row.challenge_rating);
    if (!name || !isSlug(row.slug) || !Number.isFinite(challengeRating)) return [];
    const creatureType = (CREATURE_TYPES as readonly unknown[]).includes(row.creature_type) ? (row.creature_type as string) : null;
    return [{ slug: row.slug, name, challengeRating, creatureType }];
  });
  const response = json({ success: true, monsters });
  // The SRD only changes with a new seed
  response.headers.set('Cache-Control', 'private, max-age=3600');
  return response;
};
