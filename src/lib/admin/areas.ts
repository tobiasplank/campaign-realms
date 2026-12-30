/**
 * The admin area in six sections (redesign, stage 11: S33): which section
 * holds which tab, its symbol and its painting. The address names the tab
 * (`/admin?tab=limits`) with the ids it always had, so links stay valid;
 * without one, phones show the list of sections and wide screens the overview.
 */
import type { ArtId } from '../art';
import type { IconName } from '../icons/all';
import { isOneOf } from '../validate';

export const ADMIN_TABS = ['metrics', 'users', 'invites', 'campaigns', 'reports', 'srd', 'releases', 'versions', 'system', 'limits', 'audit'] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];

export type AdminAreaId = 'overview' | 'people' | 'reports' | 'rules' | 'news' | 'system';

export interface AdminArea {
  id: AdminAreaId;
  icon: IconName;
  art: ArtId;
  /** The first one opens with the section; a single one shows no tabs */
  tabs: readonly [AdminTab, ...AdminTab[]];
}

export const ADMIN_AREAS: readonly AdminArea[] = [
  { id: 'overview', icon: 'compass', art: 'banner-outpost', tabs: ['metrics'] },
  { id: 'people', icon: 'users', art: 'banner-city', tabs: ['users', 'invites', 'campaigns'] },
  { id: 'reports', icon: 'message-square', art: 'banner-market', tabs: ['reports'] },
  { id: 'rules', icon: 'book-open', art: 'banner-indoors', tabs: ['srd'] },
  { id: 'news', icon: 'sparkles', art: 'banner-forest', tabs: ['releases', 'versions'] },
  { id: 'system', icon: 'settings', art: 'banner-coast', tabs: ['system', 'limits', 'audit'] },
];

/** The tab an address names; null for none and for unknown ones */
export const adminTabOf = (value: string | null): AdminTab | null => (isOneOf(ADMIN_TABS, value) ? value : null);

export const adminAreaOf = (tab: AdminTab): AdminArea => ADMIN_AREAS.find((area) => area.tabs.includes(tab)) ?? ADMIN_AREAS[0];

export const adminPath = (tab: AdminTab): string => `/admin?tab=${tab}`;
