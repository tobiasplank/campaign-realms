/**
 * Browser side of running encounters (phase P5d): loading the running
 * encounter, encrypting and appending events, starting and ending. Scope
 * 'all' events use the campaign key, scope 'gm' events the DM key.
 */
import { decryptCampaignMessage, encryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { EVENT_VERSION, parseEventBody, type DmEvent, type EncounterEvent, type EventScope, type PublicEvent } from './events';
import type { Authority } from './state';

export interface RunningEncounter {
  id: string;
  startedAt: string;
  startedBy: string | null;
}

export interface EncounterEnvelope {
  seq: number;
  authorId: string | null;
  scope: EventScope;
  keyVersion: number;
  iv: string;
  ciphertext: string;
  createdAt: string;
}

export interface LoadedEncounter {
  encounter: RunningEncounter | null;
  events: EncounterEvent[];
  authority: Authority;
  /** Events the reader holds no key for or that don't parse */
  unreadable: number;
}

export class EncounterError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'EncounterError';
  }
}

const url = (campaignId: string) => `/api/campaigns/${campaignId}/encounters`;

async function request<T>(campaignId: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url(campaignId), { ...init, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...init?.headers } });
  const body = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string } & T;
  if (!response.ok || !body.success) throw new EncounterError(response.status, body.error ?? 'request failed');
  return body;
}

export async function loadRunningEncounter(campaignId: string, identity: Identity): Promise<LoadedEncounter> {
  const body = await request<{ encounter: RunningEncounter | null; events: EncounterEnvelope[]; dmIds: string[]; owners: Record<string, string> }>(campaignId);
  const authority: Authority = { dmIds: new Set(body.dmIds), owners: new Map(Object.entries(body.owners)) };
  if (!body.encounter) return { encounter: null, events: [], authority, unreadable: 0 };
  const keys = await ensureCampaignKeys(campaignId, identity);
  const events: EncounterEvent[] = [];
  let unreadable = 0;
  for (const envelope of body.events) {
    const key = envelope.scope === 'all' ? keys.keys.campaign : keys.keys.dm;
    if (!key || key.version !== envelope.keyVersion) {
      unreadable++;
      continue;
    }
    try {
      const event = parseEventBody(await decryptCampaignMessage(key.key, envelope.ciphertext, envelope.iv), envelope.scope);
      if (event) events.push({ seq: envelope.seq, authorId: envelope.authorId, scope: envelope.scope, createdAt: envelope.createdAt, event });
      else unreadable++;
    } catch {
      unreadable++;
    }
  }
  return { encounter: body.encounter, events, authority, unreadable };
}

export type OutgoingEvent = { scope: 'all'; event: PublicEvent } | { scope: 'gm'; event: DmEvent };

/** Appends events in the given order */
export async function appendEvents(campaignId: string, encounterId: string, keys: CampaignKeys, events: readonly OutgoingEvent[]): Promise<void> {
  for (const { scope, event } of events) {
    const key = scope === 'all' ? keys.keys.campaign : keys.keys.dm;
    if (!key) throw new EncounterError(409, 'key missing');
    const { ciphertext, iv } = await encryptCampaignMessage(key.key, { v: EVENT_VERSION, event });
    await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'append', encounterId, scope, keyVersion: key.version, iv, ciphertext }) });
  }
}

export async function startEncounter(campaignId: string): Promise<string> {
  return (await request<{ id: string }>(campaignId, { method: 'POST', body: JSON.stringify({ action: 'start' }) })).id;
}

export async function endEncounter(campaignId: string, encounterId: string): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ action: 'end', encounterId }) });
}
