/**
 * A part of the SRD rules data (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S7). Its address carries the
 * version of the content, so browsers keep it for good; a page from before a
 * change gets today's content, which is not kept. While a table can't be read
 * the answer is an error, never a part of the content.
 *
 * GET /api/srd/rules/<items|options|names|monsters>?lang=<language>&v=<version>
 */
import type { APIRoute } from 'astro';
import { isLocale, resolveLocale, translate } from '../../../../i18n';
import { json } from '../../../../lib/http';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { logApiError } from '../../../../lib/api/errors';
import { isRulesPart, rulesFile } from '../../../../lib/srd/rulesFilesServer';

const VERSION = /^[\w-]{16}$/;

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'srdEntry.errors.signInRequired') }, 401);

  const { part } = context.params;
  const lang = context.url.searchParams.get('lang');
  const version = context.url.searchParams.get('v');
  const known = [...context.url.searchParams.keys()].every((key) => key === 'lang' || key === 'v');
  if (!isRulesPart(part) || !lang || !isLocale(lang) || !version || !VERSION.test(version) || !known) return json({ success: false, error: translate(locale, 'srdEntry.errors.notFound') }, 404);

  try {
    const file = await rulesFile(supabase, part, lang);
    // In part it would be kept for good, and who asks for an entry would take it for missing
    if (!file.complete) throw new Error('incomplete');
    return new Response(file.body, {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': file.version === version ? 'private, max-age=31536000, immutable' : 'private, no-cache' },
    });
  } catch (err) {
    logApiError('srd', 'Building the rules files failed', err);
    const response = json({ success: false, error: translate(locale, 'srdEntry.errors.rulesFailed') }, 500);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
};
