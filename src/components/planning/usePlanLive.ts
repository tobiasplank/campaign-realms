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
 *
 * What did not arrive is sent again (liveOutbox.ts), and an editor that
 * notices a gap in what it got says `hello` once more. Before a form saves
 * it asks `settle` whether its text really is the common one, so it never
 * stores over changes it has not seen.
 */
import { apiFetch } from '../../lib/api/request';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { createOutbox, postedAs, type Posted } from '../../lib/planning/liveOutbox';
import { deriveLiveKey, newLiveSession, openLive, parseRelayedPacket, sealLive, type LivePacket, type LiveType } from '../../lib/planning/live';

/** How long a joiner waits for a `sync` before it seeds the document */
const SYNC_WAIT_MS = 700;
/** Local changes are sent in batches */
const FLUSH_MS = 120;
/** The caret follows the text it stands in */
const CURSOR_MS = 300;
/** How long the others may take to answer a `hello` that asks for missing changes */
const ANSWER_MS = 1500;
/** A page that lost its stream for good tries again when somebody works on it, at most this often */
const WAKE_MS = 10_000;
/** Peers that sent nothing for this long are gone (awareness renews every 15 s) */
const PEER_TIMEOUT_MS = 35_000;
const REMOTE = Symbol('remote');

export type LiveStatus = 'connecting' | 'live' | 'offline';
/** 'pending' until the document came from a peer ('synced') or is to be filled from the stored text ('seed') */
export type LiveStart = 'pending' | 'synced' | 'seed';

/**
 * Whether the text of this page is the common one. `waiting`: others have the
 * entry open and lack changes of this page, saving now would let them store
 * over these.
 */
export type LiveSettled = 'shared' | 'alone' | 'waiting';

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
  /** Brings everyone to the same text, as far as possible right now */
  settle: () => Promise<LiveSettled>;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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
  const settleRef = useRef<() => Promise<LiveSettled>>(async () => 'alone');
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
    let connected = false;
    let reachable = true;
    /** The stream is gone for good; somebody working on the page opens it again */
    let asleep = false;
    let openedAt = 0;
    /** Changes of others may be missing until somebody answers with the document */
    let missing = false;
    let askedAt = 0;
    let askTimer: number | undefined;

    const decide = (value: Exclude<LiveStart, 'pending'>) => {
      if (decided) return;
      decided = true;
      window.clearTimeout(syncTimer);
      setStart(value);
    };
    const publishPeers = () => setPeers([...seen].map(([peerSession, peer]) => ({ session: peerSession, userId: peer.userId })));

    const showStatus = () => {
      if (!closed) setStatus(!reachable || asleep ? 'offline' : connected ? 'live' : 'connecting');
    };
    const post = async (packet: LivePacket, keepalive = false): Promise<Posted> => {
      const response = await apiFetch(`/api/campaigns/${campaignId}/planning-live`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet), keepalive });
      return postedAs(response.status);
    };
    const outbox = createOutbox({
      post: async (type, bytes) => (key ? post(await sealLive(key, entryId, type, session, dm.version, bytes)) : 'refused'),
      question: () => Y.encodeStateVector(doc),
      whole: () => (decided ? Y.encodeStateAsUpdate(doc) : null),
      onReachable: (reaches) => {
        reachable = reaches;
        showStatus();
      },
    });
    const send = (type: Exclude<LiveType, 'bye'>, bytes: Uint8Array) => {
      if (key && !closed) outbox.send(type, bytes);
    };
    const hello = () => {
      askedAt = Date.now();
      send('hello', Y.encodeStateVector(doc));
    };
    /** Asks for the document again, at most every two seconds */
    const askAgain = () => {
      askTimer ??= window.setTimeout(() => {
        askTimer = undefined;
        if (missing) hello();
      }, Math.max(0, askedAt + 2000 - Date.now()));
    };

    const flush = () => {
      window.clearTimeout(flushTimer);
      flushTimer = undefined;
      if (pending.length === 0) return;
      const update = pending.length === 1 ? pending[0] : Y.mergeUpdates(pending);
      pending = [];
      send('update', update);
    };
    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      wake();
      pending.push(update);
      flushTimer ??= window.setTimeout(flush, FLUSH_MS);
    };
    const sendAwareness = () => {
      awarenessTimer = undefined;
      send('awareness', encodeAwarenessUpdate(awareness, [doc.clientID]));
    };
    const onAwarenessUpdate = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin !== 'local' || ![...added, ...updated, ...removed].includes(doc.clientID)) return;
      awarenessTimer ??= window.setTimeout(sendAwareness, CURSOR_MS);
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
          // Yjs keeps what builds on a change that never arrived
          const gap = doc.store.pendingStructs !== null || doc.store.pendingDs !== null;
          if (gap) {
            missing = true;
            askAgain();
          } else if (packet.type === 'sync') missing = false;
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

    /** The browser won't open this stream again by itself */
    const rest = () => {
      connected = false;
      asleep = true;
      source?.close();
      showStatus();
      decide('seed');
    };
    const connect = () => {
      asleep = false;
      openedAt = Date.now();
      const opened = new EventSource(`/api/campaigns/${campaignId}/planning-live?entry=${entryId}`);
      source = opened;
      opened.addEventListener('ready', () => {
        connected = true;
        // A document from before the gap lacks what the others wrote meanwhile; they answer with it
        if (decided) missing = true;
        hello();
        outbox.again();
        showStatus();
        if (!decided) syncTimer = window.setTimeout(() => decide('seed'), SYNC_WAIT_MS);
      });
      opened.addEventListener('live', (event) => void receive((event as MessageEvent<string>).data));
      // Too many open entries of this account: the oldest one makes room and doesn't come back by itself
      opened.addEventListener('replaced', rest);
      opened.addEventListener('error', () => {
        if (closed || source !== opened || asleep) return;
        if (opened.readyState === EventSource.CLOSED) return rest();
        connected = false;
        showStatus();
      });
    };
    /** Somebody works on this page: it may listen again */
    const wake = () => {
      if (!closed && asleep && Date.now() - openedAt >= WAKE_MS) connect();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') wake();
    };

    void (async () => {
      key = await deriveLiveKey(dm.key, campaignId, entryId);
      if (closed) return;
      doc.on('update', onDocUpdate);
      awareness.on('update', onAwarenessUpdate);
      window.addEventListener('focus', wake);
      document.addEventListener('visibilitychange', onVisible);
      connect();
    })().catch(() => {
      setStatus('offline');
      decide('seed');
    });

    settleRef.current = async () => {
      if (closed || !key) return 'alone';
      flush();
      const posted = await outbox.settled();
      if (posted === 'later') return seen.size > 0 ? 'waiting' : 'alone';
      if (posted === 'sent' && connected && missing) {
        if (Date.now() - askedAt >= ANSWER_MS) hello();
        while (missing && connected && !closed && Date.now() - askedAt < ANSWER_MS) await wait(50);
      }
      return posted === 'sent' && connected && !missing ? 'shared' : 'alone';
    };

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
      void outbox.idle().then(() => post(bye, true)).catch(() => undefined);
    };
    window.addEventListener('pagehide', leave);

    return () => {
      leave();
      closed = true;
      outbox.stop();
      settleRef.current = async () => 'alone';
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('focus', wake);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearTimeout(syncTimer);
      window.clearTimeout(askTimer);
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

  const settle = useCallback(() => settleRef.current(), []);
  return { doc, awareness, status, start, peers, settle };
}
