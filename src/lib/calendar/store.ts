/**
 * Loading and saving the campaign calendar (phase J2). One row per campaign
 * by convention; should two DM roles create one at the same time, the
 * newest row wins and the other stays unused. Without a calendar the row
 * holds only the time of day (`clockOnly`).
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { CALENDAR_CONTENT } from './kinds';
import { saveWithRetry } from '../campaignContent/library';
import type { CalendarPayload } from '.';

export interface OpenCalendar {
  payload: CalendarPayload;
  handle: ContentHandle;
  rekeyRequired: boolean;
}

/** The row as it is stored: the calendar, or only the time of day of a campaign without one */
export async function loadClock(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenCalendar | null> {
  const records = (await fetchCampaignContent(campaignId, ['calendar'])).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const record of records) {
    const opened = await openCampaignContent(CALENDAR_CONTENT, record, keys, identity).catch(() => null);
    if (opened?.ok && opened.value.kind === 'calendar') return { payload: opened.value.payload, handle: opened.handle, rekeyRequired: record.rekeyRequired };
  }
  return null;
}

/** The calendar as members see it; a row that holds only the time is none */
export const shownCalendar = (stored: OpenCalendar | null): OpenCalendar | null => (stored?.payload.clockOnly ? null : stored);

export async function loadCalendar(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenCalendar | null> {
  return shownCalendar(await loadClock(campaignId, keys, identity));
}

/** Stores the calendar (DM roles); returns it opened for the next save */
export async function saveCalendar(campaignId: string, payload: CalendarPayload, previous: OpenCalendar | null, keys: CampaignKeys, identity: Identity): Promise<OpenCalendar> {
  const handle = await saveWithRetry(() =>
    saveCampaignContent(CALENDAR_CONTENT, { campaignId, kind: 'calendar', visibility: 'party', payload, ...(previous ? { previous: previous.handle, rekey: previous.rekeyRequired } : {}) }, keys, identity),
  );
  return { payload, handle, rekeyRequired: false };
}
