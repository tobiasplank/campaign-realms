/**
 * Server-side Realtime hub: one service-role connection per server process,
 * one channel per topic shared by all SSE clients that listen to it.
 * Server only (uses the service role key).
 *
 * Topics: `campaign:<uuid>` / `user:<uuid>` carry change signals (event
 * `change`, sent by the database). `planning:<uuid>` and
 * `map-drawing:<uuid>` carry the sealed packets of documents DM roles edit
 * together (liveRoute.ts): they come from this server and go to streams of
 * this server, so they are handed over right here, without a service in
 * between that may be missing or too old (2026-12-29). The app runs as one
 * process; with a second one these packets need a way between them.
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
const liveListeners = new Map<string, Set<(payload: unknown) => void>>();

function serviceClient(): SupabaseClient | null {
  if (client === undefined) client = createSupabaseServiceClient() as SupabaseClient | null;
  return client;
}

/** True when the server can relay signals (service role configured). */
export function realtimeAvailable(): boolean {
  return serviceClient() !== null;
}

function notifyAll(listeners: Iterable<(payload: unknown) => void>, payload: unknown): void {
  for (const notify of listeners) {
    try {
      notify(payload);
    } catch (err) {
      console.error('[realtime] Listener failed:', err instanceof Error ? err.name : 'unknown');
    }
  }
}

/** Listens to the changes of a private topic; the channel closes with its last listener */
function listenChanges(topicName: string, listener: (payload: unknown) => void): () => void {
  const supabase = serviceClient();
  if (!supabase) return () => {};

  let topic = topics.get(topicName);
  if (!topic) {
    const listeners = new Set<(payload: unknown) => void>();
    const channel = supabase
      .channel(topicName, { config: { private: true } })
      .on('broadcast', { event: 'change' }, ({ payload }) => notifyAll(listeners, payload))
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
  return listenChanges(topicName, (payload) => {
    const signal = parseChangeSignal(payload);
    if (signal) listener(signal);
  });
}

/** Listens to the raw packets of a topic of liveRoute.ts; callers validate them */
export function listenLive(topicName: string, listener: (payload: unknown) => void): () => void {
  const listeners = liveListeners.get(topicName) ?? new Set();
  liveListeners.set(topicName, listeners.add(listener));
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && liveListeners.get(topicName) === listeners) liveListeners.delete(topicName);
  };
}

/** Hands a packet to everyone who listens to the topic, its sender's own streams included */
export function sendLive(topicName: string, payload: Record<string, unknown>): void {
  // A copy: a listener that falls behind leaves while the packet goes round
  notifyAll([...(liveListeners.get(topicName) ?? [])], payload);
}
