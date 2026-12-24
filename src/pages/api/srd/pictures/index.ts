/**
 * Addresses of the packs with small pictures of SRD entries, of every kind
 * (src/lib/srd/picturePacks.ts).
 *
 * GET /api/srd/pictures
 */
import type { APIRoute } from 'astro';
import { resolveLocale, translate } from '../../../../i18n';
import { logApiError } from '../../../../lib/api/errors';
import { json } from '../../../../lib/http';
import { picturePackAddresses } from '../../../../lib/srd/picturePacksServer';
import { createSupabaseServerClient } from '../../../../lib/supabase';

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'srdEntry.errors.signInRequired') }, 401);
  try {
    const response = json({ success: true, packs: await picturePackAddresses(supabase) });
    response.headers.set('Cache-Control', 'private, no-cache');
    return response;
  } catch (err) {
    logApiError('srd', 'Loading the picture packs failed', err);
    return json({ success: false, error: translate(locale, 'srdEntry.errors.rulesFailed') }, 500);
  }
};
