/**
 * Window events that open the dialogs of the campaign workspace. The names
 * stand apart from the dialogs, which load on their event
 * (src/components/base/Later.tsx).
 */
import type { CampaignArea } from '../campaign/modules';

export const OPEN_SESSION_START_EVENT = 'open-session-start';
/** Another planned end for the running session (SessionBar.tsx holds the dialog) */
export const OPEN_SESSION_PLAN_EVENT = 'open-session-plan';
/** This page changed the session: what shows it reads it again without waiting for the live signal */
export const SESSION_CHANGED_EVENT = 'campaign-session-changed';
export const OPEN_SESSION_END_EVENT = 'open-session-end';
export const SHOW_PICTURE_EVENT = 'show-picture';
export const OPEN_INVITES_EVENT = 'open-campaign-invites';
/** A DM role lets the group rest (rests/GroupRest.tsx) */
export const OPEN_REST_EVENT = 'open-group-rest';

/** The menu's counts and its mark of the current page follow what the page finds out later (campaignMenu.ts) */
export const MENU_COUNT_EVENT = 'realm:menu-count';
export const MENU_AREA_EVENT = 'realm:menu-area';
/** How many items wait in an area, counted by the browser where the server can't */
export const tellCount = (area: CampaignArea, open: number): void => {
  window.dispatchEvent(new CustomEvent(MENU_COUNT_EVENT, { detail: { area, open } }));
};
/** The area a page shows now, when it changes without loading again */
export const tellArea = (area: CampaignArea): void => {
  window.dispatchEvent(new CustomEvent(MENU_AREA_EVENT, { detail: { area } }));
};
