/**
 * Browser calls of `/api/campaigns/<id>/sessions` (plan section 8.8, phases
 * S and P; parsed answers since audit fix plan WP-21, F-A5-11). Errors carry
 * the server's localized text as `ServerMessageError`.
 */
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, looseObject, nullable, obj, str, type Parser } from '../api/wire';
import { ServerMessageError } from '../ui/serverMessage';
import type { RunningSession } from './sessionTimer';

/** A played session linked to a planning folder (DM roles) */
export interface LinkedSession {
  id: string;
  startedAt: string;
  endedAt: string | null;
  planFolderId: string | null;
}

const sessionsUrl = (campaignId: string) => `/api/campaigns/${campaignId}/sessions`;
const sessionError: ErrorFactory = (status, message) => new ServerMessageError(message ?? '', status);

const runningWire: Parser<RunningSession> = obj({ id: str, startedAt: str, plannedEndAt: nullable(str), planFolderId: nullable(str) });
const linkedWire: Parser<LinkedSession> = obj({ id: str, startedAt: str, endedAt: nullable(str), planFolderId: nullable(str) });

/** The running session, or null */
export async function fetchRunningSession(campaignId: string): Promise<RunningSession | null> {
  return (await fetchWire(sessionsUrl(campaignId), undefined, looseObject({ session: nullable(runningWire) }), sessionError, { requireSuccess: true })).session;
}

/** DM roles: the running session and the sessions played from planning folders */
export async function fetchSessionFolders(campaignId: string): Promise<{ running: RunningSession | null; linked: LinkedSession[] }> {
  const body = await fetchWire(
    `${sessionsUrl(campaignId)}?folders=1`,
    undefined,
    looseObject({ session: nullable(runningWire) }, { linked: arr(linkedWire) }),
    sessionError,
    { requireSuccess: true },
  );
  return { running: body.session, linked: body.linked ?? [] };
}

/** Starts, plans, links or ends a session; returns the running session the server answers with, if any */
export async function postSessionAction(campaignId: string, body: Record<string, unknown>): Promise<RunningSession | null> {
  const answer = await fetchWire(sessionsUrl(campaignId), { method: 'POST', body: JSON.stringify(body) }, looseObject({}, { session: nullable(runningWire) }), sessionError, {
    requireSuccess: true,
  });
  return answer.session ?? null;
}

/** DM roles: adds a session played in the past; returns its id */
export async function backfillSession(campaignId: string, startedAt: string, endedAt: string): Promise<string> {
  const body = JSON.stringify({ action: 'backfill', startedAt, endedAt });
  return (await fetchWire(sessionsUrl(campaignId), { method: 'POST', body }, looseObject({ sessionId: str }), sessionError, { requireSuccess: true })).sessionId;
}

/** DM roles: deletes an ended session (the journal's session list) */
export async function deleteSession(campaignId: string, sessionId: string): Promise<void> {
  await fetchWire(`${sessionsUrl(campaignId)}?session=${encodeURIComponent(sessionId)}`, { method: 'DELETE' }, looseObject({}), sessionError, { requireSuccess: true });
}
