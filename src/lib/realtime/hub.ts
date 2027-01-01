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
 *
 * The connection to Realtime breaks now and then (its service restarts, the
 * network fails). The streams to the browsers stay open then, so nobody would
 * notice: listeners hear of the gap through `onGap`, once the topic is heard
 * again and now and then until then (`DEAF_MS`) (2026-12-29).
 */
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServiceClient } from '../supabase';
import { parseChangeSignal, type ChangeSignal } from './signal';

/** Signals were lost; `over`: from now on they arrive again */
type OnGap = (over: boolean) => void;

interface Topic {
  channel: RealtimeChannel | null;
  listeners: Map<(payload: unknown) => void, OnGap | undefined>;
  /** Realtime said that signals of the topic arrive */
  joined: boolean;
  /** Somebody listened while the topic was not heard */
  missed: boolean;
  /** Who waits for the topic to be heard */
  waiting: Set<() => void>;
  timers: { deaf?: ReturnType<typeof setTimeout>; again?: ReturnType<typeof setTimeout> };
}

/** While a topic is not heard its listeners load by themselves: first after this time, then after twice as long, at most `DEAF_MAX_MS` */
export const DEAF_MS = 30_000;
const DEAF_MAX_MS = 120_000;
/** A channel that Realtime closed is opened again after this time; after errors the library tries by itself */
const REOPEN_MS = 5_000;
/** How long a new stream waits for its topics; later it opens anyway and hears of the gap */
const HEARD_MAX_MS = 2_000;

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

const tellGap = (topic: Topic, over: boolean) => notifyAll([...topic.listeners.values()].map((onGap) => () => onGap?.(over)), undefined);

function connect(supabase: SupabaseClient, name: string, topic: Topic): void {
  const tellSoon = (wait: number) => {
    topic.timers.deaf = setTimeout(() => {
      tellGap(topic, false);
      tellSoon(Math.min(DEAF_MAX_MS, wait * 2));
    }, wait);
  };
  const channel = supabase
    .channel(name, { config: { private: true } })
    .on('broadcast', { event: 'change' }, ({ payload }) => notifyAll([...topic.listeners.keys()], payload))
    .subscribe((status, err) => {
      // Left with its last listener
      if (topics.get(name) !== topic) return;
      if (status === 'SUBSCRIBED') {
        clearTimeout(topic.timers.deaf);
        topic.timers.deaf = undefined;
        topic.joined = true;
        for (const heard of topic.waiting) heard();
        topic.waiting.clear();
        if (topic.missed) tellGap(topic, true);
        topic.missed = false;
        return;
      }
      console.warn('[realtime] Channel failed:', status, err?.name ?? 'unknown');
      topic.joined = false;
      topic.missed = true;
      if (topic.timers.deaf === undefined) tellSoon(DEAF_MS);
      if (status !== 'CLOSED') return;
      topic.channel = null;
      topic.timers.again ??= setTimeout(() => {
        topic.timers.again = undefined;
        connect(supabase, name, topic);
      }, REOPEN_MS);
    });
  topic.channel = channel;
}

/** Listens to the changes of a private topic; the channel closes with its last listener */
function listenChanges(topicName: string, listener: (payload: unknown) => void, onGap?: OnGap): () => void {
  const supabase = serviceClient();
  if (!supabase) return () => {};

  let topic = topics.get(topicName);
  if (!topic) {
    topic = { channel: null, listeners: new Map(), joined: false, missed: false, waiting: new Set(), timers: {} };
    topics.set(topicName, topic);
    connect(supabase, topicName, topic);
  }
  const listened = topic;
  listened.listeners.set(listener, onGap);
  if (onGap && !listened.joined) listened.missed = true;

  return () => {
    if (!listened.listeners.delete(listener) || listened.listeners.size > 0) return;
    if (topics.get(topicName) === listened) topics.delete(topicName);
    clearTimeout(listened.timers.deaf);
    clearTimeout(listened.timers.again);
    if (listened.channel) void supabase.removeChannel(listened.channel);
  };
}

/**
 * Opens topics and waits until their signals arrive, so a stream that opens
 * afterwards misses nothing. Returns what lets go of them; whoever wants to
 * hear them listens before.
 */
export async function holdTopics(topicNames: readonly string[]): Promise<() => void> {
  const stops = topicNames.map((name) => listenChanges(name, () => undefined));
  await Promise.all(
    topicNames.map((name) => {
      const topic = topics.get(name);
      if (!topic || topic.joined) return undefined;
      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, HEARD_MAX_MS);
        topic.waiting.add(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }),
  );
  return () => stops.forEach((stop) => stop());
}

/**
 * Listens to change signals of a private topic (`campaign:<uuid>` or
 * `user:<uuid>`). `onGap`: signals were lost, everything may have changed.
 * Returns the unsubscribe function.
 */
export function listen(topicName: string, listener: (signal: ChangeSignal) => void, onGap: OnGap): () => void {
  return listenChanges(
    topicName,
    (payload) => {
      const signal = parseChangeSignal(payload);
      if (signal) listener(signal);
    },
    onGap,
  );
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
