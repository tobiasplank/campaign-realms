/**
 * One SRD entry with its full data (phase 10.3), for detail views such as
 * the stat block of a monster in the DM content area. Texts keep the
 * user's language and English. SRD content is public CC-BY-4.0 material,
 * but the tables are only readable for signed-in users (RLS).
 *
 * GET /api/srd/<kind>/<slug>
 */
import type { APIRoute } from 'astro';
import { t, resolveLocale } from '../../../../i18n';
import { json } from '../../../../lib/http';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { isSlug, parseSrdEntry, SRD_RULESET, SRD_TABLE_BY_KIND, toContentKind } from '../../../../lib/srd/content';
import { pickLanguages } from '../../../../lib/srd/load';

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const fail = (key: string, status: number) => json({ success: false, error: t(`srdEntry.errors.${key}`, {}, locale) }, status);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail('signInRequired', 401);

  const kind = toContentKind(context.params.kind);
  const slug = context.params.slug;
  if (!kind || !isSlug(slug)) return fail('notFound', 404);

  const { data: row, error } = await supabase
    .from(SRD_TABLE_BY_KIND[kind])
    .select('id, ruleset, slug, name, description, data')
    .eq('ruleset', SRD_RULESET)
    .eq('slug', slug)
    .maybeSingle();
  if (error) {
    console.error('[srd] Loading an entry failed:', error.code, error.message);
    return fail('loadFailed', 500);
  }
  const entry = row ? parseSrdEntry(row) : null;
  if (!entry) return fail('notFound', 404);

  const languages = locale === 'en' ? ['en'] : [locale, 'en'];
  const response = json({
    success: true,
    entry: {
      kind,
      slug: entry.slug,
      name: entry.name,
      description: pickLanguages(entry.description, languages),
      data: pickLanguages(entry.data, languages),
    },
  });
  // The SRD only changes with a new seed
  response.headers.set('Cache-Control', 'private, max-age=3600');
  return response;
};
