/**
 * Current addresses of the rules files in the reader's language (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S7), for work on pages that
 * don't name them (src/lib/srd/wizardSources.ts).
 *
 * GET /api/srd/rules
 */
import type { APIRoute } from 'astro';
import { resolveLocale, translate } from '../../../../i18n';
import { json } from '../../../../lib/http';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { logApiError } from '../../../../lib/api/errors';
import { SOURCE_PARTS } from '../../../../lib/srd/rulesFiles';
import { rulesFileAddresses } from '../../../../lib/srd/rulesFilesServer';

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'srdEntry.errors.signInRequired') }, 401);
  try {
    const response = json({ success: true, files: await rulesFileAddresses(supabase, locale, SOURCE_PARTS) });
    response.headers.set('Cache-Control', 'private, no-cache');
    return response;
  } catch (err) {
    logApiError('srd', 'Building the rules files failed', err);
    return json({ success: false, error: translate(locale, 'srdEntry.errors.rulesFailed') }, 500);
  }
};
