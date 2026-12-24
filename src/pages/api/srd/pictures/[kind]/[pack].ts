/**
 * A pack with small pictures of SRD entries (src/lib/srd/picturePacks.ts).
 * Its address carries the version, so browsers keep it for good; a page from
 * before a change gets today's pack, which is not kept.
 *
 * GET /api/srd/pictures/<item|spell|monster|spell-large|monster-large|wide>/<0 to 7>?v=<version>
 */
import type { APIRoute } from 'astro';
import { resolveLocale, translate } from '../../../../../i18n';
import { logApiError } from '../../../../../lib/api/errors';
import { json } from '../../../../../lib/http';
import { isPackKind } from '../../../../../lib/srd/pictureKinds';
import { picturePack } from '../../../../../lib/srd/picturePacksServer';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../../lib/supabase';

const VERSION = /^[\w-]{16}$/;
/** How long browsers keep a pack: for good, or a while when pictures are missing in it; not when it has another version than its address */
const keep = (current: boolean, complete: boolean) => (!current ? 'private, no-cache' : complete ? 'private, max-age=31536000, immutable' : 'private, max-age=900');

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'srdEntry.errors.signInRequired') }, 401);

  const { kind, pack } = context.params;
  const version = context.url.searchParams.get('v');
  const known = [...context.url.searchParams.keys()].every((key) => key === 'v');
  const notFound = () => json({ success: false, error: translate(locale, 'srdEntry.errors.notFound') }, 404);
  if (!isPackKind(kind) || !pack || !/^[0-7]$/.test(pack) || !version || !VERSION.test(version) || !known) return notFound();

  try {
    const service = createSupabaseServiceClient();
    if (!service) throw new Error('no service client');
    const file = await picturePack(supabase, service, kind, Number(pack));
    if (!file) return notFound();
    return new Response(file.body, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(file.body.length),
        'Cache-Control': keep(file.version === version, file.complete),
      },
    });
  } catch (err) {
    logApiError('srd', 'Building a picture pack failed', err);
    return json({ success: false, error: translate(locale, 'srdEntry.errors.rulesFailed') }, 500);
  }
};
