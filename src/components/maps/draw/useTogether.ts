/**
 * The live channel of an open drawing (plan
 * 20261227_plan_map_drawing_together.md, section 3): seals and sends what
 * together.ts wants to tell the other DM roles, and hands it what they send.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../../lib/api/request';
import { mapLive } from '../../../lib/maps/drawing/live';
import type { DrawingSaver } from '../../../lib/maps/drawing/saving';
import { openTogether, packShared, unpackShared, type Together, type TogetherState } from '../../../lib/maps/drawing/together';
import { LIVE_LIMITS, newLiveSession, parseRelayedPacket, type LivePacket } from '../../../lib/realtime/live';
import { onPageKept } from '../../../lib/realtime/pageCache';
import type { MapAccess } from '../OpenMapPage';

/** The browser connects again by itself after a broken line, but not after an answer that refuses it */
const REOPEN_WAITS_MS = [5000, 15_000, 60_000] as const;
/** A page that made room for a newer one listens again when somebody works on it, at most this often */
const WAKE_MS = 10_000;
/** A packet that hangs longer counts as lost, or everything after it would wait for it */
const SEND_WITHIN_MS = 10_000;
const ALONE: TogetherState = { peers: [], broken: false };

export interface TogetherInHand extends TogetherState, Pick<Together, 'hold' | 'busy' | 'finishing' | 'pull' | 'pulled'> {
  /** Runs `listener` whenever `pulled` says something else, several times a second and without rendering */
  watchPulls: (listener: () => void) => () => void;
  /** Parts changed here, `null` for the settings */
  changed: (ids: Iterable<string | null>) => void;
}

/**
 * `stopped`: the drawing isn't saved any more, so nothing is shared either.
 * `onLost`: somebody else has the part now that was held here.
 */
export function useTogether({ campaignId, keys }: MapAccess, drawingId: string, saver: DrawingSaver, stopped: boolean, onLost: (id: string, userId: string) => void): TogetherInHand {
  const [state, setState] = useState(ALONE);
  const together = useRef<Omit<Together, 'joined' | 'lost' | 'left' | 'receive' | 'close'> | null>(null);
  const watchers = useRef(new Set<() => void>());
  const lost = useRef(onLost);
  lost.current = onLost;
  const dm = keys.keys.dm ?? null;
  const dmKey = useRef(dm?.key);
  dmKey.current = dm?.key;
  const version = dm?.version ?? null;

  useEffect(() => {
    const secret = dmKey.current;
    if (!secret || version === null || stopped) return;
    const session = newLiveSession();
    const entry = drawingId.toLowerCase();
    const address = `/api/campaigns/${campaignId}/map-drawing-live`;
    const watched = watchers.current;
    let closed = false;
    let source: EventSource | null = null;
    let reopen: ReturnType<typeof setTimeout> | undefined;
    let refused = 0;
    let asleep = false;
    let openedAt = 0;
    /** Packets open one after another, so each finds the state the one before left */
    let line: Promise<unknown> = Promise.resolve();
    const key = mapLive.deriveKey(secret, campaignId, entry);

    const post = async (packet: LivePacket, keepalive = false): Promise<boolean> => (await apiFetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet), keepalive, signal: AbortSignal.timeout(SEND_WITHIN_MS) })).ok;
    const live = openTogether({
      session,
      saver,
      onState: setState,
      onLost: (id, userId) => lost.current(id, userId),
      onPull: () => watchers.current.forEach((watcher) => watcher()),
      send: async (type, content) => {
        const packet = await mapLive.seal(await key, entry, type, session, version, await packShared(content));
        // Larger than any part that can be saved
        return packet.data.length > LIVE_LIMITS.data || post(packet);
      },
    });
    together.current = {
      changed: (ids) => {
        wake();
        live.changed(ids);
      },
      hold: live.hold,
      busy: live.busy,
      finishing: live.finishing,
      pull: live.pull,
      pulled: live.pulled,
    };

    const receive = async (raw: string): Promise<void> => {
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        return;
      }
      const packet = parseRelayedPacket(value);
      if (!packet || packet.session === session || packet.entry !== entry) return;
      if (packet.type === 'bye') return live.receive(packet, null);
      // Sealed with an older or newer DM key: what it holds arrives when it is stored
      if (packet.v !== version) return;
      const bytes = await mapLive.open(await key, packet);
      const content = bytes && (await unpackShared(bytes));
      if (content !== null) live.receive(packet, content);
    };
    const connect = () => {
      asleep = false;
      openedAt = Date.now();
      // Never two at once, whoever asks
      clearTimeout(reopen);
      source?.close();
      const opened = new EventSource(`${address}?entry=${entry}`);
      source = opened;
      opened.addEventListener('ready', () => {
        refused = 0;
        live.joined();
      });
      opened.addEventListener('live', (event) => {
        if (event instanceof MessageEvent && typeof event.data === 'string') {
          const { data } = event;
          line = line.then(() => receive(data)).catch((err: unknown) => console.error('[maps] Reading a live packet failed:', err instanceof Error ? err.name : 'unknown'));
        }
      });
      // Too many open documents of this account: the oldest page makes room and must not come back by itself
      opened.addEventListener('replaced', () => {
        asleep = true;
        opened.close();
        live.lost();
      });
      opened.addEventListener('error', () => {
        if (closed || asleep || source !== opened) return;
        live.lost();
        if (opened.readyState === EventSource.CLOSED) reopen = setTimeout(connect, REOPEN_WAITS_MS[Math.min(refused++, REOPEN_WAITS_MS.length - 1)]);
      });
    };
    function wake(): void {
      if (!closed && asleep && Date.now() - openedAt >= WAKE_MS) connect();
    }
    const onVisible = () => document.visibilityState === 'visible' && wake();
    connect();

    const bye = () => void post({ entry, type: 'bye', session, v: version, iv: '', data: '' }, true).catch(() => undefined);
    // The drawing with what isn't stored yet is still there when somebody goes back; `hello` makes them known again and brings what they missed
    const stopWatching = onPageKept({
      away: () => {
        bye();
        clearTimeout(reopen);
        source?.close();
        source = null;
        // A page that comes back is seen before `back` runs: `wake` must not connect as well
        asleep = false;
        live.left();
      },
      back: () => {
        refused = 0;
        connect();
      },
    });
    window.addEventListener('focus', wake);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      closed = true;
      stopWatching();
      window.removeEventListener('focus', wake);
      document.removeEventListener('visibilitychange', onVisible);
      clearTimeout(reopen);
      source?.close();
      live.close();
      bye();
      together.current = null;
      setState(ALONE);
      watched.forEach((watcher) => watcher());
    };
  }, [campaignId, drawingId, saver, version, stopped]);

  const changed = useCallback((ids: Iterable<string | null>) => together.current?.changed(ids), []);
  const hold = useCallback<Together['hold']>((id) => together.current?.hold(id), []);
  const busy = useCallback<Together['busy']>((on) => together.current?.busy(on), []);
  const finishing = useCallback<Together['finishing']>((on) => together.current?.finishing(on), []);
  const pull = useCallback<Together['pull']>((next) => together.current?.pull(next), []);
  const pulled = useCallback<Together['pulled']>(() => together.current?.pulled() ?? new Map(), []);
  const watchPulls = useCallback((listener: () => void) => {
    const all = watchers.current;
    all.add(listener);
    return () => void all.delete(listener);
  }, []);
  return { ...state, changed, hold, busy, finishing, pull, pulled, watchPulls };
}
