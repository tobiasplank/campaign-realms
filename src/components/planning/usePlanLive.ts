/**
 * Live co-editing session of one planning entry (phase R): a Yjs document
 * and awareness, kept in step with the other DM roles editing the same
 * entry through sealed packets (src/lib/realtime/live.ts) over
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
 * notices a gap in what it got says `hello` once more. Editors tell each
 * other which stored version their text holds (livePresence.ts), so a form
 * never stores over a version it has not seen (liveSave.ts).
 */
import { apiFetch } from '../../lib/api/request';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { presences, reaches, stateOf, type LivePresence, type LiveReach } from '../../lib/planning/livePresence';
import type { LiveSession } from '../../lib/planning/liveSave';
import { createOutbox, postedAs, type Posted } from '../../lib/planning/liveOutbox';
import { planLive } from '../../lib/planning/live';
import { newLiveSession, parseRelayedPacket, type LivePacket, type LiveType } from '../../lib/realtime/live';
import { onPageKept } from '../../lib/realtime/pageCache';

/** How long a joiner waits for a `sync` before it seeds the document */
const SYNC_WAIT_MS = 700;
/** Local changes are sent in batches */
const FLUSH_MS = 120;
/** The caret follows the text it stands in */
const CURSOR_MS = 300;
/** A packet without an answer by then counts as lost */
const POST_MS = 10_000;
/** A form that saves waits at most this long for its packets */
const SETTLE_MS = 12_000;
/** How long a joiner whose `hello` can't be sent waits before it seeds the document */
const UNHEARD_MS = 3000;
/** How long the others may take to answer a `hello` that asks for missing changes, or to tell what they stored */
const ANSWER_MS = 1500;
/** A page that lost its stream for good tries again when somebody works on it, at most this often */
const WAKE_MS = 10_000;
/** Peers that sent nothing for this long are gone (awareness renews every 15 s) */
const PEER_TIMEOUT_MS = 35_000;
const REMOTE = Symbol('remote');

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
  /** What the form asks before and after it saves */
  session: LiveSession;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface Options {
  campaignId: string;
  entryId: string;
  /** The stored version the page opened */
  revision: number;
  keys: CampaignKeys;
  /** Name and color slot shown at this editor's caret */
  user: { name: string; slot: number };
}

export function usePlanLive({ campaignId, entryId, revision, keys, user }: Options): PlanLive {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- another entry needs a new document
  const doc = useMemo(() => new Y.Doc(), [entryId]);
  const awareness = useMemo(() => new Awareness(doc), [doc]);
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const [start, setStart] = useState<LiveStart>('pending');
  const [peers, setPeers] = useState<LivePeer[]>([]);
  const revisionRef = useRef(revision);
  revisionRef.current = revision;
  /** Without a live document only the version the page opened counts */
  const [alone] = useState<LiveSession>(() => ({ settle: async () => 'ready', knows: () => revisionRef.current, hears: async () => false, saved: async () => undefined }));
  const sessionRef = useRef(alone);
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
    // With another key this editor joins anew: the caret it took back with the old one has to be there again
    if (awareness.getLocalState() === null) awareness.setLocalState({ user: userRef.current });
    let closed = false;
    let left = false;
    /** What the others saw of this editor when the page was left; it comes back with the page */
    let shown: Record<string, unknown> | null = null;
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
    /** The version the document was filled from; null while a peer has not told it */
    let seed: number | null = null;
    /** The newest stored version whose text the document holds; null while a peer has not told it */
    let holds: number | null = null;
    /** How far the text of that version went (livePresence.ts) */
    let reached: LiveReach = {};
    /** Editors whose document was filled from another version: nothing of theirs is merged */
    const foreign = new Set<string>();
    /** Editors whose text was older than the version this page opened; one that just hears of it is asked again */
    const stale = new Set<string>();

    const decide = (value: Exclude<LiveStart, 'pending'>) => {
      if (decided) return;
      decided = true;
      window.clearTimeout(syncTimer);
      if (value === 'seed') seed = holds = revisionRef.current;
      learn();
      // Before the first change of ours: whoever filled a document from another version must not merge it
      if (value === 'seed') sendAwareness(true);
      setStart(value);
      if (missing) askAgain();
    };
    /** While this page waits for a text: whether that editor holds an older version than the page opened */
    const isStale = (from: string) => {
      const saved = presences(awareness).find((other) => other.session === from)?.saved;
      return saved !== undefined && saved < revisionRef.current;
    };
    /** Tells the others what the document holds */
    const present = () => {
      if (seed === null || holds === null) return;
      awareness.setLocalStateField('live', { session, seed, saved: holds, ...reached } satisfies LivePresence);
    };
    /** Takes in what the others tell about theirs; `answered`: `from` just sent its document */
    const learn = (from?: string, answered = false) => {
      const others = presences(awareness);
      if (decided && seed === null) seed = others.find((other) => other.session === from)?.seed ?? null;
      for (const other of others) {
        if (seed !== null && other.seed !== seed) foreign.add(other.session);
        else if (decided && seed !== null && !missing && other.saved > (holds ?? 0)) {
          if (reaches(doc, other, answered && other.session === from)) {
            holds = other.saved;
            reached = { state: other.state, ...(other.cut ? { cut: other.cut } : {}) };
          } else {
            // A change got lost without a trace: the others answer with the document
            missing = true;
            askAgain();
          }
        }
      }
      const told = awareness.getLocalState()?.live as LivePresence | undefined;
      if (told?.saved !== holds || told?.seed !== seed) present();
    };
    const publishPeers = () => setPeers([...seen].map(([peerSession, peer]) => ({ session: peerSession, userId: peer.userId })));

    const showStatus = () => {
      if (!closed) setStatus(!reachable || asleep ? 'offline' : connected ? 'live' : 'connecting');
    };
    const post = async (packet: LivePacket, keepalive = false): Promise<Posted> => {
      const response = await apiFetch(`/api/campaigns/${campaignId}/planning-live`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet), keepalive, signal: AbortSignal.timeout(POST_MS) });
      return postedAs(response.status);
    };
    const outbox = createOutbox({
      post: async (type, bytes) => (key ? post(await planLive.seal(key, entryId, type, session, dm.version, bytes)) : 'refused'),
      question: () => Y.encodeStateVector(doc),
      whole: () => (decided ? Y.encodeStateAsUpdate(doc) : null),
      presence: () => encodeAwarenessUpdate(awareness, [doc.clientID]),
      onReachable: (reaches) => {
        reachable = reaches;
        showStatus();
      },
    });
    const send = (type: Exclude<LiveType, 'bye'>, bytes: Uint8Array) => {
      if (key && !closed) outbox.send(type, bytes);
    };
    const company = () => [...seen.keys()].some((peer) => !foreign.has(peer));
    const hello = () => {
      const asked = (askedAt = Date.now());
      send('hello', Y.encodeStateVector(doc));
      // Heard by everyone and answered by nobody: nobody is there who has more
      void outbox.settled().then(async (posted) => {
        await wait(ANSWER_MS);
        if (closed || posted !== 'sent' || !missing || !connected || asked !== askedAt) return;
        const answered = [...seen].some(([peer, { at }]) => at >= asked && !foreign.has(peer));
        if (answered || hasGap()) return askAgain();
        missing = false;
        learn();
      });
    };
    /** Yjs keeps what builds on a change that never arrived */
    const hasGap = () => doc.store.pendingStructs !== null || doc.store.pendingDs !== null;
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
    const sendAwareness = (must = false) => {
      window.clearTimeout(awarenessTimer);
      awarenessTimer = undefined;
      if (key && !closed) outbox.send('awareness', encodeAwarenessUpdate(awareness, [doc.clientID]), must);
    };
    const onAwarenessUpdate = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin !== 'local' || ![...added, ...updated, ...removed].includes(doc.clientID)) return;
      awarenessTimer ??= window.setTimeout(() => sendAwareness(), CURSOR_MS);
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
      const bytes = await planLive.open(key, packet);
      if (!bytes || closed) return;
      const known = seen.has(packet.session);
      seen.set(packet.session, { userId: packet.from, at: Date.now() });
      if (!known) publishPeers();
      try {
        if (packet.type === 'hello') {
          // Our cursor first: it tells whose text follows. Only an editor that holds the document answers
          sendAwareness();
          if (decided && !foreign.has(packet.session)) send('sync', Y.encodeStateAsUpdate(doc, bytes));
        } else if (packet.type !== 'awareness' && foreign.has(packet.session)) {
          return;
        } else if (packet.type === 'update' && !decided) {
          // Nothing to build on yet; the sync of its sender holds it too
          missing = true;
        } else if (packet.type === 'sync' && !decided && isStale(packet.session)) {
          stale.add(packet.session);
        } else if (packet.type === 'sync' || packet.type === 'update') {
          Y.applyUpdate(doc, bytes, REMOTE);
          if (hasGap()) {
            missing = true;
            askAgain();
          } else if (packet.type === 'sync') missing = false;
          if (packet.type === 'sync') {
            decide('synced');
            learn(packet.session, true);
          }
        } else if (packet.type === 'awareness') {
          applyAwarenessUpdate(awareness, bytes, REMOTE);
          learn(packet.session);
          if (!decided && stale.has(packet.session) && !isStale(packet.session)) {
            stale.delete(packet.session);
            hello();
          }
        }
      } catch (err) {
        console.warn('[planning] A live packet could not be applied:', err);
      }
    };

    const prune = () => {
      const now = Date.now();
      let changed = false;
      for (const [peerSession, peer] of seen) {
        if (now - peer.at > PEER_TIMEOUT_MS) {
          seen.delete(peerSession);
          changed = true;
        }
      }
      if (changed) publishPeers();
    };
    const pruning = window.setInterval(prune, 10_000);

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
        // Our document's version first, so nobody mixes theirs with one from another
        if (decided) sendAwareness();
        hello();
        outbox.again();
        showStatus();
        if (decided) return;
        window.clearTimeout(syncTimer);
        syncTimer = window.setTimeout(() => decide('seed'), UNHEARD_MS);
        void outbox.settled().then((posted) => {
          if (closed || decided || posted !== 'sent') return;
          window.clearTimeout(syncTimer);
          syncTimer = window.setTimeout(() => decide('seed'), SYNC_WAIT_MS);
        });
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
    /** Somebody works on this page: it may listen again. A page that comes back is seen before `back` runs, which connects by itself */
    const wake = () => {
      if (!closed && !left && asleep && Date.now() - openedAt >= WAKE_MS) connect();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') wake();
    };

    void (async () => {
      key = await planLive.deriveKey(dm.key, campaignId, entryId);
      if (closed) return;
      doc.on('update', onDocUpdate);
      awareness.on('update', onAwarenessUpdate);
      window.addEventListener('focus', wake);
      document.addEventListener('visibilitychange', onVisible);
      if (!left) connect();
    })().catch(() => {
      setStatus('offline');
      decide('seed');
    });

    const knows = () => holds ?? revisionRef.current;
    const inTime = <T,>(work: Promise<T>, ms: number, otherwise: T) => Promise.race([work, wait(ms).then(() => otherwise)]);
    sessionRef.current = {
      settle: async () => {
        if (closed || !key) return 'ready';
        flush();
        return (await inTime<Posted>(outbox.settled(), SETTLE_MS, 'later')) === 'later' && company() ? 'waiting' : 'ready';
      },
      knows,
      hears: async (stored) => {
        for (const until = Date.now() + ANSWER_MS; knows() < stored && connected && Date.now() < until; ) await wait(50);
        return knows() >= stored;
      },
      saved: async (stored) => {
        // Who lacks a change of ours must not take the stored text for its own
        if (closed || seed === null || (await inTime<Posted>(outbox.settled(), ANSWER_MS, 'later')) !== 'sent') return;
        if (stored >= knows()) reached = stateOf(doc);
        holds = Math.max(knows(), stored);
        present();
        sendAwareness(true);
        await inTime<unknown>(outbox.settled(), ANSWER_MS, null);
      },
    };

    const leave = () => {
      if (left) return;
      left = true;
      flush();
      shown = awareness.getLocalState();
      removeAwarenessStates(awareness, [doc.clientID], 'local');
      if (awarenessTimer !== undefined) {
        window.clearTimeout(awarenessTimer);
        sendAwareness();
      }
      const bye: LivePacket = { entry: entryId.toLowerCase(), type: 'bye', session, v: dm.version, iv: '', data: '' };
      // Not after the page came back: it would take this editor away from the others again
      void outbox.idle().then(() => (left ? post(bye, true) : undefined)).catch(() => undefined);
    };
    const stopWatching = onPageKept({
      away: () => {
        leave();
        connected = false;
        source?.close();
        source = null;
      },
      // The text is still here; what the others wrote meanwhile they send once the stream is open
      back: () => {
        left = false;
        prune();
        if (shown) awareness.setLocalState(shown);
        if (closed || !key) return;
        connect();
        showStatus();
      },
    });

    return () => {
      leave();
      closed = true;
      outbox.stop();
      sessionRef.current = alone;
      stopWatching();
      window.removeEventListener('focus', wake);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearTimeout(syncTimer);
      window.clearTimeout(askTimer);
      window.clearTimeout(flushTimer);
      window.clearInterval(pruning);
      doc.off('update', onDocUpdate);
      awareness.off('update', onAwarenessUpdate);
      source?.close();
      // Whoever still belongs here says so again with the new key; who lost the role doesn't
      setPeers([]);
      removeAwarenessStates(awareness, [...awareness.getStates().keys()].filter((client) => client !== doc.clientID), REMOTE);
    };
  }, [doc, awareness, campaignId, entryId, dmVersion, alone]);

  useEffect(
    () => () => {
      awareness.destroy();
      doc.destroy();
    },
    [doc, awareness],
  );

  const [session] = useState<LiveSession>(() => ({
    settle: () => sessionRef.current.settle(),
    knows: () => sessionRef.current.knows(),
    hears: (stored) => sessionRef.current.hears(stored),
    saved: (stored) => sessionRef.current.saved(stored),
  }));
  return { doc, awareness, status, start, peers, session };
}
