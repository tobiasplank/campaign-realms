/**
 * Server-side Realtime hub: one service-role connection per server process,
 * one channel per topic shared by all SSE clients that listen to it.
 * Server only (uses the service role key).
 */
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServiceClient } from '../supabase';
import { parseChangeSignal, type ChangeSignal } from './signal';

type Listener = (signal: ChangeSignal) => void;

interface Topic {
  channel: RealtimeChannel;
  listeners: Set<Listener>;
}

let client: SupabaseClient | null | undefined;
const topics = new Map<string, Topic>();

function serviceClient(): SupabaseClient | null {
  if (client === undefined) client = createSupabaseServiceClient() as SupabaseClient | null;
  return client;
}

/** True when the server can relay signals (service role configured). */
export function realtimeAvailable(): boolean {
  return serviceClient() !== null;
}

/**
 * Listens to a private topic (`campaign:<uuid>` or `user:<uuid>`). Returns
 * the unsubscribe function; the channel closes with its last listener.
 */
export function listen(topicName: string, listener: Listener): () => void {
  const supabase = serviceClient();
  if (!supabase) return () => {};

  let topic = topics.get(topicName);
  if (!topic) {
    const listeners = new Set<Listener>();
    const channel = supabase
      .channel(topicName, { config: { private: true } })
      .on('broadcast', { event: 'change' }, ({ payload }) => {
        const signal = parseChangeSignal(payload);
        if (!signal) return;
        for (const notify of listeners) {
          try {
            notify(signal);
          } catch (err) {
            console.error('[realtime] Listener failed:', err);
          }
        }
      })
      .subscribe((status, err) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn(`[realtime] ${topicName}: ${status}`, err?.message ?? '');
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
