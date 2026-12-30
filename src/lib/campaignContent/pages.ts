/**
 * Shared checks of the DM content pages (/campaigns/<public_id>/content/...):
 * signed in, member of the campaign and a DM role. RLS hides campaigns the
 * caller is not a member of.
 */
import type { AstroGlobal } from 'astro';
import { unreadPage } from '../api/unread';
import { createSupabaseServerClient } from '../supabase';
import { campaignPath, isPublicId } from '../campaign/invites';
import { campaignRoleOf } from '../campaign/roles';
import { isCampaignDm } from '../rbac';
import { resolveLocale, type Locale } from '../../i18n';
import { toCampaign } from '../campaign/campaign';
import type { Campaign, CampaignRole } from '../../types/database.types';

/** A page of the campaign for every member (e.g. the log) */
export interface MemberPage {
  supabase: ReturnType<typeof createSupabaseServerClient>;
  userId: string;
  locale: Locale;
  publicId: string;
  role: CampaignRole;
  campaign: { id: string; title: string };
  /** The whole campaign, for the workspace frame (ribbon, modules, banner) */
  workspace: Campaign;
}

/** A page for DM roles only (content area, player management) */
export type ContentPage = MemberPage;

/** Signed in and member of the campaign, or the answer to send instead */
export async function memberPage(Astro: AstroGlobal): Promise<MemberPage | Response> {
  const publicId = Astro.params.publicId?.toLowerCase();
  if (!isPublicId(publicId)) return Astro.redirect('/dashboard');

  const supabase = createSupabaseServerClient(Astro);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Astro.redirect('/login?redirect=' + encodeURIComponent(Astro.url.pathname + Astro.url.search));

  const { data: campaign, error } = await supabase.from('campaigns').select('*').eq('public_id', publicId).maybeSingle();
  if (error) return unreadPage(Astro, error);
  if (!campaign) return Astro.redirect('/dashboard');
  const { data: member, error: memberError } = await supabase
    .from('campaign_members')
    .select('role')
    .eq('campaign_id', campaign.id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (memberError) return unreadPage(Astro, memberError);
  const role = campaignRoleOf(campaign.owner_id, user.id, member?.role);
  if (!role) return Astro.redirect('/dashboard');

  const locale = (Astro.locals.locale || resolveLocale(Astro)) as Locale;
  return { supabase, userId: user.id, locale, publicId, role, campaign: { id: campaign.id, title: campaign.title }, workspace: toCampaign(campaign) };
}

export async function contentPage(Astro: AstroGlobal): Promise<ContentPage | Response> {
  const page = await memberPage(Astro);
  if (page instanceof Response) return page;
  if (!isCampaignDm(page.role)) return Astro.redirect(campaignPath(page.publicId));
  return page;
}

/** Path of the DM content area */
export const contentAreaPath = (publicId: string): string => `/campaigns/${publicId}/content`;
