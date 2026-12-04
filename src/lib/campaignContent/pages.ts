/**
 * Shared checks of the DM content pages (/campaigns/<public_id>/content/...):
 * signed in, member of the campaign and a DM role. RLS hides campaigns the
 * caller is not a member of.
 */
import type { AstroGlobal } from 'astro';
import { createSupabaseServerClient } from '../supabase';
import { campaignPath, isPublicId } from '../campaign/invites';
import { toCampaignRole } from '../campaign/roles';
import { isCampaignDm } from '../rbac';
import { resolveLocale, type Locale } from '../../i18n';

export interface ContentPage {
  supabase: ReturnType<typeof createSupabaseServerClient>;
  userId: string;
  locale: Locale;
  publicId: string;
  campaign: { id: string; title: string };
}

export async function contentPage(Astro: AstroGlobal): Promise<ContentPage | Response> {
  const publicId = Astro.params.publicId?.toLowerCase();
  if (!isPublicId(publicId)) return Astro.redirect('/dashboard');

  const supabase = createSupabaseServerClient(Astro);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Astro.redirect('/login?redirect=' + encodeURIComponent(Astro.url.pathname + Astro.url.search));

  const { data: campaign } = await supabase.from('campaigns').select('id, title, owner_id').eq('public_id', publicId).maybeSingle();
  if (!campaign) return Astro.redirect('/dashboard');
  const { data: member } = await supabase
    .from('campaign_members')
    .select('role')
    .eq('campaign_id', campaign.id)
    .eq('user_id', user.id)
    .maybeSingle();
  const role = campaign.owner_id === user.id ? 'owner' : toCampaignRole(member?.role);
  if (!isCampaignDm(role)) return Astro.redirect(campaignPath(publicId));

  const locale = (Astro.locals.locale || resolveLocale(Astro)) as Locale;
  return { supabase, userId: user.id, locale, publicId, campaign: { id: campaign.id, title: campaign.title } };
}

/** Path of the DM content area */
export const contentAreaPath = (publicId: string): string => `/campaigns/${publicId}/content`;
