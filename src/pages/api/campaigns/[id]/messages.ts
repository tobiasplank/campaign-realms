/**
 * Messages of a campaign: the cockpit chat (type 'chat', phase P5a), the dice stream (type 'roll', plan
 * 20261206_plan_level_up.md, section 5.3) and players' advancement entries
 * (type 'advancement', step L5). Content is encrypted with the campaign key
 * in the browser (src/lib/campaign/rollStream.ts, advancementStore.ts); the
 * server stores and returns envelopes only.
 *
 * GET   ?type=roll|advancement|chat: the latest messages, newest first (RLS:
 *       campaign members); rolls also with &sender=<id>: those of one member
 * POST  { type, keyVersion, iv, ciphertext }: the triggers set time and
 *       session, check the key version, the campaign rules for players'
 *       advancement entries and limit the rate
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull, SEALED_BODY_BYTES } from '../../../../lib/http';
import { isUuid, objectWith } from '../../../../lib/validate';
import { loadPeople, orUnread } from '../../../../lib/characters/server';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import { MEMBER_ROLLS_LIMIT, ROLL_STREAM_LIMIT, type MessageEnvelope } from '../../../../lib/campaign/rollStream';
import { CHAT_STREAM_LIMIT } from '../../../../lib/campaign/chat';

/** Advancement entries wait for an answer; the ledger remembers up to 1000 handled ones */
const LIMITS: Record<MessageType, number> = { roll: ROLL_STREAM_LIMIT, advancement: 500, chat: CHAT_STREAM_LIMIT };

const MESSAGE_TYPES = ['roll', 'advancement', 'chat'] as const;
type MessageType = (typeof MESSAGE_TYPES)[number];
const isMessageType = (value: unknown): value is MessageType => MESSAGE_TYPES.includes(value as MessageType);

/** Base64 of the stored columns; the database limits the sizes */
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const type = context.url.searchParams.get('type') ?? 'roll';
  if (!isMessageType(type)) return contentError('invalidRequest', 400, locale);
  const sender = context.url.searchParams.get('sender');
  if (sender !== null && (type !== 'roll' || !isUuid(sender))) return contentError('invalidRequest', 400, locale);
  let query = supabase
    .from('campaign_messages')
    .select('id, sender_id, created_at, key_version, iv, encrypted_content')
    .eq('campaign_id', campaignId)
    .eq('message_type', type);
  if (sender !== null) query = query.eq('sender_id', sender);
  const { data, error } = await query.order('created_at', { ascending: false }).limit(sender === null ? LIMITS[type] : MEMBER_ROLLS_LIMIT);
  if (error) {
    console.error('[messages] Loading failed:', error.code);
    return contentError('loadFailed', 500, locale);
  }
  const rows = data ?? [];
  // Without names the messages still come; the page then says "someone"
  const people = await orUnread(loadPeople(supabase, rows.map((row) => row.sender_id)));
  const messages: MessageEnvelope[] = rows.map((row) => ({
    id: row.id,
    senderId: row.sender_id,
    senderName: people?.get(row.sender_id)?.name ?? '',
    createdAt: row.created_at ?? '',
    keyVersion: row.key_version,
    iv: row.iv,
    ciphertext: row.encrypted_content,
  }));
  return json({ success: true, messages });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;
  const body = objectWith(await readJsonOrNull(context.request, SEALED_BODY_BYTES), ['type', 'keyVersion', 'iv', 'ciphertext']);
  if (!body || !isMessageType(body.type)) return contentError('invalidRequest', 400, locale);
  const { keyVersion, iv, ciphertext } = body;
  if (!Number.isInteger(keyVersion) || (keyVersion as number) < 1) return contentError('invalidRequest', 400, locale);
  if (typeof iv !== 'string' || typeof ciphertext !== 'string' || !BASE64.test(iv) || !BASE64.test(ciphertext)) {
    return contentError('invalidRequest', 400, locale);
  }
  const { data, error } = await supabase
    .from('campaign_messages')
    .insert({ campaign_id: campaignId, sender_id: userId, message_type: body.type, key_version: keyVersion as number, iv, encrypted_content: ciphertext })
    .select('id, created_at')
    .single();
  if (error) return contentWriteError(error, locale);
  return json({ success: true, id: data.id, createdAt: data.created_at });
};
