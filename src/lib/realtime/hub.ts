/**
 * Server-side Realtime hub: one service-role connection per server process,
 * one channel per topic shared by all SSE clients that listen to it.
 * Server only (uses the service role key).
 *
 * Topics: `campaign:<uuid>` / `user:<uuid>` carry change signals (event
 * `change`, sent by the database); `planning:<uuid>` carries the sealed
 * co-editing packets of a campaign's planning (event `live`, phase R),
 * sent by the server itself through `broadcast`.
 */
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServiceClient } from '../supabase';
import { parseChangeSignal, type ChangeSignal } from './signal';

interface Topic {
  channel: RealtimeChannel;
  listeners: Set<(payload: unknown) => void>;
}

let client: SupabaseClient | null | undefined;
const topics = new Map<string, Topic>();
const senders = new Map<string, RealtimeChannel>();

function serviceClient(): SupabaseClient | null {
  if (client === undefined) client = createSupabaseServiceClient() as SupabaseClient | null;
  return client;
}

/** True when the server can relay signals (service role configured). */
export function realtimeAvailable(): boolean {
  return serviceClient() !== null;
}

/** Listens to one event of a private topic; the channel closes with its last listener */
function listenEvent(topicName: string, event: string, listener: (payload: unknown) => void): () => void {
  const supabase = serviceClient();
  if (!supabase) return () => {};

  let topic = topics.get(topicName);
  if (!topic) {
    const listeners = new Set<(payload: unknown) => void>();
    const channel = supabase
      .channel(topicName, { config: { private: true } })
      .on('broadcast', { event }, ({ payload }) => {
        for (const notify of listeners) {
          try {
            notify(payload);
          } catch (err) {
            console.error('[realtime] Listener failed:', err instanceof Error ? err.name : 'unknown');
          }
        }
      })
      .subscribe((status, err) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn('[realtime] Channel failed:', status, err?.name ?? 'unknown');
      });
    topic = { channel, listeners };
    topics.set(topicName, topic);
  }
  topic.listeners.add(listener);

  return () => {
    const current = topics.get(topicName);
    if (!current) return;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      topics.delete(topicName);
      void supabase.removeChannel(current.channel);
    }
  };
}

/**
 * Listens to change signals of a private topic (`campaign:<uuid>` or
 * `user:<uuid>`). Returns the unsubscribe function.
 */
export function listen(topicName: string, listener: (signal: ChangeSignal) => void): () => void {
  return listenEvent(topicName, 'change', (payload) => {
    const signal = parseChangeSignal(payload);
    if (signal) listener(signal);
  });
}

/** Listens to the raw `live` packets of a planning topic (`planning:<uuid>`); callers validate them */
export function listenLive(topicName: string, listener: (payload: unknown) => void): () => void {
  return listenEvent(topicName, 'live', listener);
}

/** Sends a `live` packet to a planning topic over HTTP. Returns false when Realtime refused it. */
export async function broadcastLive(topicName: string, payload: Record<string, unknown>): Promise<boolean> {
  const supabase = serviceClient();
  if (!supabase) return false;
  let channel = senders.get(topicName);
  if (!channel) {
    channel = supabase.channel(`${topicName}`, { config: { private: true } });
    senders.set(topicName, channel);
  }
  const result = await channel.httpSend('live', payload).catch((err: unknown) => ({ success: false as const, status: 0, error: String(err) }));
  if (!result.success) console.warn(`[realtime] Sending to ${topicName} failed:`, result.status, result.error);
  return result.success;
}
