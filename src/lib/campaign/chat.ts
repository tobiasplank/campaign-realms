/**
 * Chat of the session cockpit (phase P5a): messages of type 'chat' in
 * `campaign_messages`, encrypted with the campaign key in the browser.
 * Every member reads them; the server sees sender, time, size and key
 * version only.
 */
import { encryptCampaignMessage, decryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys } from './keys';
import type { MessageEnvelope } from './rollStream';

export const CHAT_MESSAGE_VERSION = 1;
export const CHAT_TEXT_MAX = 1000;
/** Latest chat messages the cockpit loads */
export const CHAT_STREAM_LIMIT = 100;

export interface ChatPayload {
  v: typeof CHAT_MESSAGE_VERSION;
  text: string;
}

export interface ChatEntry {
  id: string;
  senderId: string;
  senderName: string;
  createdAt: string;
  text: string;
}

/** Trims the text; null when it is empty or too long */
export function cleanChatText(value: string): string | null {
  const text = value.trim();
  return text.length > 0 && text.length <= CHAT_TEXT_MAX ? text : null;
}

/** Validates decrypted content; null when it isn't a chat message of this version */
export function parseChatPayload(value: unknown): ChatPayload | null {
  if (typeof value !== 'object' || value === null) return null;
  const { v, text } = value as Record<string, unknown>;
  if (v !== CHAT_MESSAGE_VERSION || typeof text !== 'string') return null;
  const clean = cleanChatText(text);
  return clean === text ? { v, text } : null;
}

export class ChatError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ChatError';
  }
}

export async function sendChatMessage(campaignId: string, identity: Identity, value: string): Promise<void> {
  const text = cleanChatText(value);
  if (!text) throw new ChatError(400, 'invalid text');
  const campaignKey = (await ensureCampaignKeys(campaignId, identity)).keys.campaign;
  if (!campaignKey) throw new ChatError(409, 'campaign key missing');
  const payload: ChatPayload = { v: CHAT_MESSAGE_VERSION, text };
  const { ciphertext, iv } = await encryptCampaignMessage(campaignKey.key, payload);
  const response = await fetch(`/api/campaigns/${campaignId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ type: 'chat', keyVersion: campaignKey.version, iv, ciphertext }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ChatError(response.status, body.error ?? 'send failed');
  }
}

/** Latest chat messages, newest first; older key versions and damaged content are left out */
export async function loadChat(campaignId: string, identity: Identity): Promise<ChatEntry[]> {
  const response = await fetch(`/api/campaigns/${campaignId}/messages?type=chat`, { headers: { Accept: 'application/json' } });
  const body = (await response.json().catch(() => ({}))) as { success?: boolean; messages?: MessageEnvelope[]; error?: string };
  if (!response.ok || !body.success || !body.messages) throw new ChatError(response.status, body.error ?? 'load failed');
  const campaignKey = (await ensureCampaignKeys(campaignId, identity)).keys.campaign;
  if (!campaignKey) return [];
  const entries: ChatEntry[] = [];
  for (const envelope of body.messages) {
    if (envelope.keyVersion !== campaignKey.version) continue;
    try {
      const payload = parseChatPayload(await decryptCampaignMessage(campaignKey.key, envelope.ciphertext, envelope.iv));
      if (payload) entries.push({ id: envelope.id, senderId: envelope.senderId, senderName: envelope.senderName, createdAt: envelope.createdAt, text: payload.text });
    } catch {
      // Damaged or foreign ciphertext: not shown
    }
  }
  return entries;
}
