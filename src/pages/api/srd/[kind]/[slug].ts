/**
 * One SRD entry with its full data (phase 10.3), for detail views such as
 * the stat block of a monster in the DM content area. Texts keep the
 * user's language and English. SRD content is public CC-BY-4.0 material,
 * but the tables are only readable for signed-in users (RLS).
 *
 * GET /api/srd/<kind>/<slug>
 *
 * Admin changes (`srd_overrides`, phase I1) are merged in; `modified` marks
 * an entry that differs from the SRD and `image` carries its picture,
 * the admin's or the default one.
 */
import type { APIRoute } from 'astro';
import { resolveLocale, translate } from '../../../../i18n';
import { json } from '../../../../lib/http';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { isSlug, parseSrdEntry, SRD_RULESET, SRD_TABLE_BY_KIND, toContentKind } from '../../../../lib/srd/content';
import { loadSrdOverrides, pickLanguages, pickText } from '../../../../lib/srd/load';
import { defaultImage } from '../../../../lib/srd/defaultPictures';
import { applySrdOverride, overrideKey } from '../../../../lib/srd/overrides';

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const fail = (key: string, status: number) => json({ success: false, error: translate(locale, `srdEntry.errors.${key}`) }, status);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail('signInRequired', 401);

  const kind = toContentKind(context.params.kind);
  const slug = context.params.slug;
  if (!kind || !isSlug(slug)) return fail('notFound', 404);

  const [{ data: row, error }, overrides] = await Promise.all([
    supabase.from(SRD_TABLE_BY_KIND[kind]).select('id, ruleset, slug, name, description, data').eq('ruleset', SRD_RULESET).eq('slug', slug).maybeSingle(),
    loadSrdOverrides(supabase, [kind]),
  ]);
  if (error) {
    console.error('[srd] Loading an entry failed:', error.code);
    return fail('loadFailed', 500);
  }
  const parsed = row ? parseSrdEntry(row) : null;
  if (!parsed) return fail('notFound', 404);
  const entry = { slug: parsed.slug, ...applySrdOverride(parsed, overrides.get(overrideKey(kind, parsed.slug))) };

  const image = entry.image ?? defaultImage(kind, entry.slug);

  const languages = locale === 'en' ? ['en'] : [locale, 'en'];
  const response = json({
    success: true,
    entry: {
      kind,
      slug: entry.slug,
      name: entry.name,
      description: pickText(entry.description, languages),
      data: pickLanguages(entry.data, languages, true),
      ...(entry.modified ? { modified: true } : {}),
      ...(image ? { image } : {}),
    },
  });
  // Admins may change entries: browsers check again after a few minutes
  response.headers.set('Cache-Control', 'private, max-age=300');
  return response;
};
