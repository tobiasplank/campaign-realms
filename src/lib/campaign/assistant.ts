/**
 * Assistant consent (local MCP server for the member's own AI agent, plan
 * 20261215_plan_claude_mcp_server.md, phase M0): owners and co-owners switch
 * it on per campaign (`campaigns.module_settings.assistant`), every member
 * agrees on their own (`campaign_assistant_consents`). The assistant serves
 * a campaign only while it is on and every current member agreed to the
 * current text version (`assistantReady`); the local MCP server asks
 * `/api/campaigns/<id>/assistant` before every campaign it opens.
 */
import type { Json } from '../../types/database.types';
import { fetchWire } from '../api/client';
import { arr, bool, int, looseObject, obj, str } from '../api/wire';
import { ServerMessageError } from '../ui/serverMessage';
import { isObject } from '../validate';

/** Version of the consent text; raising it asks every member again */
export const ASSISTANT_CONSENT_VERSION = 1;

/** Reads `campaigns.module_settings.assistant.enabled`; anything else is off */
export function assistantEnabled(settings: Json | null | undefined): boolean {
  return isObject(settings) && isObject(settings.assistant) && settings.assistant.enabled === true;
}

export interface AssistantConsent {
  userId: string;
  version: number;
  createdAt: string;
}

export interface AssistantStatus {
  enabled: boolean;
  version: number;
  /** Current members (owner included) */
  members: string[];
  consents: AssistantConsent[];
  /** Members who still have to agree to the current version */
  missing: string[];
  ready: boolean;
  /** The reader may switch it on or off */
  canManage: boolean;
}

/** Who still has to agree, and whether the assistant may serve the campaign */
export function assistantStatus(enabled: boolean, members: readonly string[], consents: readonly AssistantConsent[], canManage: boolean, version = ASSISTANT_CONSENT_VERSION): AssistantStatus {
  const agreed = new Set(consents.filter((consent) => consent.version >= version).map((consent) => consent.userId));
  const unique = [...new Set(members)];
  const missing = unique.filter((member) => !agreed.has(member));
  return {
    enabled,
    version,
    members: unique,
    consents: consents.filter((consent) => unique.includes(consent.userId)),
    missing,
    ready: enabled && unique.length > 0 && missing.length === 0,
    canManage,
  };
}

export const ASSISTANT_ACTIONS = ['consent', 'withdraw', 'enable', 'disable'] as const;
export type AssistantAction = (typeof ASSISTANT_ACTIONS)[number];

const statusWire = looseObject({
  status: obj({
    enabled: bool,
    version: int,
    members: arr(str),
    consents: arr(obj({ userId: str, version: int, createdAt: str })),
    missing: arr(str),
    ready: bool,
    canManage: bool,
  }),
});

const toError = (_status: number, message: string | undefined) => new ServerMessageError(message ?? '');

export async function fetchAssistantStatus(campaignId: string): Promise<AssistantStatus> {
  return (await fetchWire(`/api/campaigns/${campaignId}/assistant`, undefined, statusWire, toError, { requireSuccess: true })).status;
}

/** Agree, withdraw, or (owners and co-owners) switch the assistant on or off */
export async function changeAssistant(campaignId: string, action: AssistantAction): Promise<AssistantStatus> {
  const init = { method: 'POST', body: JSON.stringify({ action }) };
  return (await fetchWire(`/api/campaigns/${campaignId}/assistant`, init, statusWire, toError, { requireSuccess: true })).status;
}
