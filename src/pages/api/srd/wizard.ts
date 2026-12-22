/**
 * The SRD rules content the character wizard works with (all character
 * options, spells and items), for islands that need it only sometimes: the
 * Commoner wizard loads it once the DM gives a commoner class levels. Pages that
 * always need it render it into the page instead (`loadWizardContent`).
 *
 * GET /api/srd/wizard                in the reader's language
 * GET /api/srd/wizard?languages=all  in every language (the assistant)
 */
import type { APIRoute } from 'astro';
import { resolveLocale, translate } from '../../../i18n';
import { json } from '../../../lib/http';
import { createSupabaseServerClient } from '../../../lib/supabase';
import { loadWizardContent } from '../../../lib/srd/load';

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'srdEntry.errors.signInRequired') }, 401);

  const sources = await loadWizardContent(supabase, context.url.searchParams.get('languages') === 'all' ? null : locale);
  if (sources.length === 0) return json({ success: false, error: translate(locale, 'srdEntry.errors.loadFailed') }, 500);
  const response = json({ success: true, sources });
  // Admins may change entries: browsers check again after a few minutes
  response.headers.set('Cache-Control', 'private, max-age=300');
  return response;
};
