/**
 * Live co-editing session of one planning entry (phase R): a Yjs document
 * and awareness, kept in step with the other DM roles editing the same
 * entry through sealed packets (src/lib/planning/live.ts) over
 * `/api/campaigns/<id>/planning-live`.
 *
 * Joining: the editor says `hello` with its state vector; editors already
 * there answer with what it lacks (`sync`). Without an answer within a
 * moment, the joiner fills the document from the stored revision itself
 * (`seed`). Seeds are built with a fixed Yjs client id, so two editors
 * seeding the same revision at once produce identical items that merge
 * instead of doubling the text.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { deriveLiveKey, newLiveSession, openLive, parseRelayedPacket, sealLive, type LivePacket, type LiveType } from '../../lib/planning/live';

/** How long a joiner waits for a `sync` before it seeds the document */
const SYNC_WAIT_MS = 700;
/** Local changes are sent in batches */
const FLUSH_MS = 60;
/** Peers that sent nothing for this long are gone (awareness renews every 15 s) */
const PEER_TIMEOUT_MS = 35_000;
const REMOTE = Symbol('remote');
/** Client id of seeded items; identical seeds merge */
export const SEED_CLIENT_ID = 1;

export type LiveStatus = 'connecting' | 'live' | 'offline';
/** 'pending' until the document came from a peer ('synced') or is to be filled from the stored text ('seed') */
export type LiveStart = 'pending' | 'synced' | 'seed';

export interface LivePeer {
  session: string;
  userId: string;
}

export interface PlanLive {
  doc: Y.Doc;
  awareness: Awareness;
  status: LiveStatus;
  start: LiveStart;
  /** Other editors of this entry, one per open form */
  peers: LivePeer[];
}

interface Options {
  campaignId: string;
  entryId: string;
  keys: CampaignKeys;
  /** Name and color slot shown at this editor's caret */
  user: { name: string; slot: number };
}

export function usePlanLive({ campaignId, entryId, keys, user }: Options): PlanLive {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- another entry needs a new document
  const doc = useMemo(() => new Y.Doc(), [entryId]);
  const awareness = useMemo(() => new Awareness(doc), [doc]);
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const [start, setStart] = useState<LiveStart>('pending');
  const [peers, setPeers] = useState<LivePeer[]>([]);
  const userRef = useRef(user);
  userRef.current = user;
  const dmRef = useRef(keys.keys.dm ?? null);
  dmRef.current = keys.keys.dm ?? null;
  const dmVersion = keys.keys.dm?.version ?? null;

  useEffect(() => {
    awareness.setLocalStateField('user', userRef.current);
  }, [awareness, user.name, user.slot]);
  // The caret extension sets the same field once the editor is shown

  useEffect(() => {
    const dm = dmRef.current;
    if (!dm) {
      setStatus('offline');
      setStart('seed');
      return;
    }
    let closed = false;
    let left = false;
    let decided = false;
    const session = newLiveSession();
    const seen = new Map<string, { userId: string; at: number }>();
    let key: CryptoKey | null = null;
    let source: EventSource | null = null;
    let syncTimer: number | undefined;
    let flushTimer: number | undefined;
    let awarenessTimer: number | undefined;
    let pending: Uint8Array[] = [];
    let chain: Promise<unknown> = Promise.resolve();

    const decide = (value: Exclude<LiveStart, 'pending'>) => {
      if (decided) return;
      decided = true;
      window.clearTimeout(syncTimer);
      setStart(value);
    };
    const publishPeers = () => setPeers([...seen].map(([peerSession, peer]) => ({ session: peerSession, userId: peer.userId })));

    const post = (packet: LivePacket, keepalive = false) =>
      fetch(`/api/campaigns/${campaignId}/planning-live`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet), keepalive }).then((response) => {
        if (response.status === 503) setStatus('offline');
      });
    /** Packets go out one after another, so updates arrive in order */
    const send = (type: Exclude<LiveType, 'bye'>, bytes: Uint8Array) => {
      if (!key || closed) return;
      const sealKey = key;
      chain = chain.then(() => sealLive(sealKey, entryId, type, session, dm.version, bytes).then((packet) => post(packet))).catch(() => undefined);
    };

    const flush = () => {
      flushTimer = undefined;
      if (pending.length === 0) return;
      const update = pending.length === 1 ? pending[0] : Y.mergeUpdates(pending);
      pending = [];
      send('update', update);
    };
    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      pending.push(update);
      flushTimer ??= window.setTimeout(flush, FLUSH_MS);
    };
    const sendAwareness = () => {
      awarenessTimer = undefined;
      send('awareness', encodeAwarenessUpdate(awareness, [doc.clientID]));
    };
    const onAwarenessUpdate = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin !== 'local' || ![...added, ...updated, ...removed].includes(doc.clientID)) return;
      awarenessTimer ??= window.setTimeout(sendAwareness, 100);
    };

    const receive = async (raw: string) => {
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        return;
      }
      const packet = parseRelayedPacket(value);
      if (!packet || packet.session === session || packet.entry !== entryId.toLowerCase() || !key) return;
      if (packet.type === 'bye') {
        if (seen.delete(packet.session)) publishPeers();
        return;
      }
      if (packet.v !== dm.version) return;
      const bytes = await openLive(key, packet);
      if (!bytes || closed) return;
      const known = seen.has(packet.session);
      seen.set(packet.session, { userId: packet.from, at: Date.now() });
      if (!known) publishPeers();
      try {
        if (packet.type === 'hello') {
          // Only an editor that holds the document answers; the joiner gets our cursor too
          if (decided) send('sync', Y.encodeStateAsUpdate(doc, bytes));
          sendAwareness();
        } else if (packet.type === 'sync' || packet.type === 'update') {
          Y.applyUpdate(doc, bytes, REMOTE);
          if (packet.type === 'sync') decide('synced');
        } else if (packet.type === 'awareness') {
          applyAwarenessUpdate(awareness, bytes, REMOTE);
        }
      } catch (err) {
        console.warn('[planning] A live packet could not be applied:', err);
      }
    };

    const prune = window.setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [peerSession, peer] of seen) {
        if (now - peer.at > PEER_TIMEOUT_MS) {
          seen.delete(peerSession);
          changed = true;
        }
      }
      if (changed) publishPeers();
    }, 10_000);

    void (async () => {
      key = await deriveLiveKey(dm.key, campaignId, entryId);
      if (closed) return;
      doc.on('update', onDocUpdate);
      awareness.on('update', onAwarenessUpdate);
      source = new EventSource(`/api/campaigns/${campaignId}/planning-live?entry=${entryId}`);
      source.addEventListener('ready', () => {
        setStatus('live');
        // Also after a reconnect: peers answer with what we missed
        send('hello', Y.encodeStateVector(doc));
        if (!decided) syncTimer = window.setTimeout(() => decide('seed'), SYNC_WAIT_MS);
      });
      source.addEventListener('live', (event) => void receive((event as MessageEvent<string>).data));
      source.addEventListener('error', () => {
        if (closed) return;
        if (source?.readyState === EventSource.CLOSED) {
          setStatus('offline');
          decide('seed');
        } else setStatus('connecting');
      });
    })().catch(() => {
      setStatus('offline');
      decide('seed');
    });

    const leave = () => {
      if (left) return;
      left = true;
      flush();
      removeAwarenessStates(awareness, [doc.clientID], 'local');
      if (awarenessTimer !== undefined) {
        window.clearTimeout(awarenessTimer);
        sendAwareness();
      }
      const bye: LivePacket = { entry: entryId.toLowerCase(), type: 'bye', session, v: dm.version, iv: '', data: '' };
      void chain.then(() => post(bye, true)).catch(() => undefined);
    };
    window.addEventListener('pagehide', leave);

    return () => {
      leave();
      closed = true;
      window.removeEventListener('pagehide', leave);
      window.clearTimeout(syncTimer);
      window.clearTimeout(flushTimer);
      window.clearInterval(prune);
      doc.off('update', onDocUpdate);
      awareness.off('update', onAwarenessUpdate);
      source?.close();
    };
  }, [doc, awareness, campaignId, entryId, dmVersion]);

  useEffect(
    () => () => {
      awareness.destroy();
      doc.destroy();
    },
    [doc, awareness],
  );

  return { doc, awareness, status, start, peers };
}
