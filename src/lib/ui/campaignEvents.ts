/**
 * Window events that open the dialogs of the campaign workspace. The names
 * stand apart from the dialogs, which load on their event
 * (src/components/base/Later.tsx).
 */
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
