/**
 * The kind of campaign content the calendar enters (campaignContent/registry.ts).
 */
import { parseCalendar } from '.';
import { strict, type ContentKinds } from '../campaignContent/registry';

export const CALENDAR_CONTENT = {
  calendar: strict(parseCalendar),
} as const satisfies ContentKinds;
