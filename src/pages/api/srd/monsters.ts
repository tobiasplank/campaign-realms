/**
 * Names and list facts of every SRD monster, for picking the stat block of
 * a companion on the character page and for the cards of prepared fights
 * (XP that differ from the challenge rating's, pictures). Names keep every language, so the
 * search finds a creature in any of them. The stat blocks come from
 * /api/srd/rules/monsters.
 *
 * GET /api/srd/monsters
 */
import type { APIRoute } from 'astro';
import { resolveLocale, translate } from '../../../i18n';
import { json } from '../../../lib/http';
import { createSupabaseServerClient } from '../../../lib/supabase';
import { isSlug, parseSrdLocalizedText, SRD_RULESET } from '../../../lib/srd/content';
import { CREATURE_TYPES, SRD_EDITIONS } from '../../../lib/srd/schema';
import type { Json } from '../../../types/supabase.generated';
import type { MonsterIndexEntry } from '../../../lib/companions/creatures';
import { defaultImage } from '../../../lib/srd/defaultPictures';
import { loadSrdOverrides } from '../../../lib/srd/load';
import { mergeLocalizedText, overrideChangesEntry, overriddenFacts, overrideKey, type SrdImage } from '../../../lib/srd/overrides';
import { statBlockXp } from '../../../lib/encounters/difficulty';

interface Row {
  slug: string;
  name: Json;
  challenge_rating: number | string;
  xp: Json;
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
    supabase.from('monsters').select('slug, name, challenge_rating, xp:data->xp, creature_type:data->creatureType, edition:data->edition').eq('ruleset', SRD_RULESET).order('slug'),
    loadSrdOverrides(supabase, ['monster']),
  ]);
  if (error) {
    console.error('[srd] Loading the monster index failed:', error.code);
    return json({ success: false, error: translate(locale, 'srdEntry.errors.loadFailed') }, 500);
  }
  const xp: Record<string, number> = {};
  const images: Record<string, SrdImage> = {};
  const monsters = ((data ?? []) as unknown as Row[]).flatMap((row): MonsterIndexEntry[] => {
    const original = parseSrdLocalizedText(row.name);
    // Admin changes win (phase I1)
    const override = overrides.get(overrideKey('monster', row.slug));
    const challengeRating = overriddenFacts({ challengeRating: Number(row.challenge_rating) }, override?.data).challengeRating ?? NaN;
    if (!original || !isSlug(row.slug) || !Number.isFinite(challengeRating)) return [];
    const name = mergeLocalizedText(original, override?.name ?? null);
    const type = override?.data ? override.data.creatureType : row.creature_type;
    const creatureType = (CREATURE_TYPES as readonly unknown[]).includes(type) ? (type as string) : null;
    const edition = SRD_EDITIONS.find((value) => value === row.edition);
    const ownXp = statBlockXp({ xp: override?.data ? override.data.xp : row.xp, challengeRating });
    if (ownXp !== statBlockXp({ challengeRating })) xp[row.slug] = ownXp;
    const image = override?.image ?? defaultImage('monster', row.slug);
    if (image) images[row.slug] = image;
    return [{ slug: row.slug, name, challengeRating, creatureType, ...(overrideChangesEntry(override) ? { modified: true as const } : {}), ...(edition ? { edition } : {}) }];
  });
  const response = json({ success: true, monsters, xp, images });
  // Admins may change entries: browsers check again after a few minutes
  response.headers.set('Cache-Control', 'private, max-age=300');
  return response;
};
