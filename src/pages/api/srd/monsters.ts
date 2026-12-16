/**
 * Names and list facts of every SRD monster, for picking the stat block of
 * a companion on the character page. Names keep every language, so the
 * search finds a creature in any of them. The stat block itself comes from
 * /api/srd/monster/<slug>.
 *
 * GET /api/srd/monsters
 */
import type { APIRoute } from 'astro';
import { resolveLocale, translate } from '../../../i18n';
import { json } from '../../../lib/http';
import { createSupabaseServerClient } from '../../../lib/supabase';
import { isSlug, parseSrdLocalizedText, SRD_RULESET } from '../../../lib/srd/content';
import { CREATURE_TYPES, MONSTER_EDITIONS } from '../../../lib/srd/schema';
import type { Json } from '../../../types/supabase.generated';
import type { MonsterIndexEntry } from '../../../lib/companions/creatures';
import { loadSrdOverrides } from '../../../lib/srd/load';
import { mergeLocalizedText, overrideChangesEntry, overriddenFacts, overrideKey } from '../../../lib/srd/overrides';

interface Row {
  slug: string;
  name: Json;
  challenge_rating: number | string;
  creature_type: Json;
  edition: Json;
}

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'srdEntry.errors.signInRequired') }, 401);

  const [{ data, error }, overrides] = await Promise.all([
    supabase.from('monsters').select('slug, name, challenge_rating, creature_type:data->creatureType, edition:data->edition').eq('ruleset', SRD_RULESET).order('slug'),
    loadSrdOverrides(supabase, ['monster']),
  ]);
  if (error) {
    console.error('[srd] Loading the monster index failed:', error.code);
    return json({ success: false, error: translate(locale, 'srdEntry.errors.loadFailed') }, 500);
  }
  const monsters = ((data ?? []) as unknown as Row[]).flatMap((row): MonsterIndexEntry[] => {
    const original = parseSrdLocalizedText(row.name);
    // Admin changes win (phase I1)
    const override = overrides.get(overrideKey('monster', row.slug));
    const challengeRating = overriddenFacts({ challengeRating: Number(row.challenge_rating) }, override?.data).challengeRating ?? NaN;
    if (!original || !isSlug(row.slug) || !Number.isFinite(challengeRating)) return [];
    const name = mergeLocalizedText(original, override?.name ?? null);
    const type = override?.data ? override.data.creatureType : row.creature_type;
    const creatureType = (CREATURE_TYPES as readonly unknown[]).includes(type) ? (type as string) : null;
    const edition = MONSTER_EDITIONS.find((value) => value === row.edition);
    return [{ slug: row.slug, name, challengeRating, creatureType, ...(overrideChangesEntry(override) ? { modified: true as const } : {}), ...(edition ? { edition } : {}) }];
  });
  const response = json({ success: true, monsters });
  // Admins may change entries: browsers check again after a few minutes
  response.headers.set('Cache-Control', 'private, max-age=300');
  return response;
};
