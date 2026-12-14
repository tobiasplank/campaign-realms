/**
 * Names and list facts of SRD monsters, spells and items (phase M): the
 * @-mention picker loads them once when it first opens; the encyclopedia
 * (phase E) also asks for species. Names keep the
 * user's language and English.
 *
 * GET /api/srd/names
 */
import type { APIRoute } from 'astro';
import { resolveLocale, translate } from '../../../i18n';
import { json } from '../../../lib/http';
import { createSupabaseServerClient } from '../../../lib/supabase';
import { loadSrdIndex } from '../../../lib/srd/load';

const KINDS = ['monster', 'spell', 'item'] as const;
/** With ?species=1 also species (encyclopedia originals) */
const WITH_SPECIES = ['monster', 'spell', 'item', 'species'] as const;

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'srdEntry.errors.signInRequired') }, 401);
  const entries = await loadSrdIndex(supabase, locale, context.url.searchParams.has('species') ? WITH_SPECIES : KINDS);
  const response = json({ success: true, entries });
  response.headers.set('Cache-Control', 'private, max-age=300');
  return response;
};
