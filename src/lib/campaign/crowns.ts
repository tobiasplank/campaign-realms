/**
 * The two crowns of a campaign (plan
 * documentation/20261221_plan_next_stage/03_roles.md, sections 3 and 4). The
 * gold crown is `campaigns.owner_id`, the silver one `deputy_owner_id`: a DM
 * who takes over when the owner leaves or stays away. The database decides
 * who may ask for the gold crown and when it moves; this reads that state,
 * picks what the member list shows and sends the member's choice.
 */
import { fetchWire } from '../api/client';
import { int, looseObject, nullable, obj, oneOf, str, type Parser } from '../api/wire';
import { givingUpAccess } from '../realtime/access';
import { ServerMessageError } from '../ui/serverMessage';
import type { AssignableRole } from './memberRoles';
import type { TransferPreviousRole } from './roles';

/** `deputy`: the holder of the silver crown asks; `dm`: any DM, because nobody else can act */
export const CROWN_REQUEST_KINDS = ['deputy', 'dm'] as const;
export type CrownRequestKind = (typeof CROWN_REQUEST_KINDS)[number];

/** Days the owner must have been away, and days they have to answer (as in the database) */
export const CROWN_TERMS: Record<CrownRequestKind, { absent: number; answer: number }> = {
  deputy: { absent: 14, answer: 3 },
  dm: { absent: 30, answer: 7 },
};

const requestShape = obj({ requesterId: str, kind: oneOf(CROWN_REQUEST_KINDS), absentDays: int, askedAt: str, dueAt: str });

export const crownsWire = obj({
  ownerId: str,
  deputyId: nullable(str),
  /** Whole days since the owner was last here; null for members who are no DMs */
  absentDays: nullable(int),
  /** The request the reader may make now */
  mayAsk: nullable(oneOf(CROWN_REQUEST_KINDS)),
  request: nullable(requestShape),
});
export type Crowns = ReturnType<typeof crownsWire>;
export type CrownRequest = ReturnType<typeof requestShape>;

/** What stands above the member list, null for nothing */
export type CrownNotice =
  /** A request is running; `mine`: the reader made it, `answer`: the reader is the owner */
  | { kind: 'running'; request: CrownRequest; mine: boolean; answer: boolean }
  /** The owner is away; `ask`: the reader may ask for the gold crown now */
  | { kind: 'away'; days: number; by: CrownRequestKind; ask: boolean };

export function crownNotice(crowns: Crowns, userId: string): CrownNotice | null {
  if (crowns.request) return { kind: 'running', request: crowns.request, mine: crowns.request.requesterId === userId, answer: crowns.ownerId === userId };
  if (crowns.absentDays === null || crowns.ownerId === userId) return null;
  if (crowns.mayAsk) return { kind: 'away', days: crowns.absentDays, by: crowns.mayAsk, ask: true };
  // The other DMs read that the silver crown may take over
  if (crowns.deputyId && crowns.deputyId !== userId && crowns.absentDays >= CROWN_TERMS.deputy.absent) return { kind: 'away', days: crowns.absentDays, by: 'deputy', ask: false };
  return null;
}

const DAY_MS = 86_400_000;

/** "Day 2 of 7" of a running request */
export function requestDay(request: Pick<CrownRequest, 'kind' | 'askedAt'>, now: number): { day: number; of: number } {
  const of = CROWN_TERMS[request.kind].answer;
  const passed = Math.floor((now - Date.parse(request.askedAt)) / DAY_MS);
  return { day: Math.min(of, Math.max(1, passed + 1)), of };
}

/** Deadlines end with a day in Central European time (private.crown_deadline), so they are named in it everywhere */
export const formatDeadline = (dueAt: string, locale: string): string => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'Europe/Berlin' }).format(new Date(dueAt));

/** A running request as the owner meets it when they come back */
export interface OwnerCrownRequest {
  campaignId: string;
  title: string;
  requesterId: string;
  requesterName: string;
  absentDays: number;
  dueAt: string;
}

const done = looseObject({});
const send = <T>(url: string, method: string, body: unknown, parser: Parser<T>, keepalive = false): Promise<T> =>
  fetchWire(url, { method, keepalive, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, parser, (status, message) => new ServerMessageError(message ?? '', status), { requireSuccess: true });

export const fetchCrowns = async (campaignId: string): Promise<Crowns> => (await send(`/api/campaigns/${campaignId}/crowns`, 'GET', undefined, looseObject({ crowns: crownsWire }))).crowns;

/** Asks the owner for the gold crown; the server mails them */
export const requestCrown = (campaignId: string) => send(`/api/campaigns/${campaignId}/crowns`, 'POST', { action: 'request' }, done);

/** Withdraws the own request, or refuses it as the owner */
export const endCrownRequest = (campaignId: string) => send(`/api/campaigns/${campaignId}/crowns`, 'POST', { action: 'end' }, done);

/** Gives the silver crown to a DM, or takes it back with null; `keepalive` lets it finish while the page unloads */
export const setDeputy = (campaignId: string, userId: string | null, keepalive = false) => send(`/api/campaigns/${campaignId}/crowns`, 'POST', { action: 'deputy', userId }, done, keepalive);

/** Passes the gold crown on */
export const passCrown = (campaignId: string, newOwnerId: string, previousRole: TransferPreviousRole, becomeDeputy: boolean) =>
  givingUpAccess(() => send(`/api/campaigns/${campaignId}/owner`, 'POST', { newOwnerId, previousRole, becomeDeputy }, done));

export const changeMemberRole = (campaignId: string, userId: string, role: AssignableRole, keepalive = false) => send(`/api/campaigns/${campaignId}/members`, 'PATCH', { userId, role }, done, keepalive);

export const removeMember = (campaignId: string, userId: string) => send(`/api/campaigns/${campaignId}/members`, 'DELETE', { userId }, done);

/** The reader leaves the campaign; the page goes on to the dashboard */
export const leaveCampaign = (campaignId: string, ownId: string) => givingUpAccess(() => removeMember(campaignId, ownId));

const closedKey = (request: OwnerCrownRequest) => `realm:crown-request-closed:${request.campaignId}:${request.dueAt}`;

/** The owner closed the request without an answer in this browser session */
export function wasClosed(request: OwnerCrownRequest): boolean {
  try {
    return window.sessionStorage.getItem(closedKey(request)) !== null;
  } catch {
    // Storage is blocked: show it again rather than never
    return false;
  }
}

export function rememberClosed(request: OwnerCrownRequest): void {
  try {
    window.sessionStorage.setItem(closedKey(request), '1');
  } catch (err) {
    console.warn('[crowns] Remembering the closed dialog failed:', err instanceof Error ? err.name : 'unknown');
  }
}
