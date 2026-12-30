/**
 * The campaign's message streams for the cockpit chat and the dashboard
 * board (phase P5a; plan 20261215_plan_play_streams_and_casting.md, phase
 * P5): chat, dice stream and the running encounter's events, decrypted in
 * the browser once the vault is unlocked and reloaded live.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { loadChat, type ChatEntry } from '../../../lib/campaign/chat';
import { loadRolls, showsInStream, type StreamRoll } from '../../../lib/campaign/rollStream';
import { afterLoad, NOT_LOADED, type StreamState } from '../../../lib/campaign/streamState';
import type { EventLine } from '../../../lib/encounters/describe';
import type { Combatant } from '../../../lib/encounters/state';
import { useRunningFight } from '../../../lib/encounters/useRunningFight';
import { onIdentityUnlocked } from '../../../lib/realtime/events';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const LIVE_TABLES = ['campaign_messages', 'campaign_keys'] as const;

export interface CampaignStreams {
  identity: Identity | null;
  /** The keys were looked up and aren't unlocked */
  locked: boolean;
  /** Each loads and fails on its own */
  chat: StreamState<ChatEntry>;
  rolls: StreamState<StreamRoll>;
  /** With the answers only the asking DM role sees (a declined roll); null until they loaded */
  rollMessages: StreamRoll[] | null;
  /** Lines of the running fight; an empty list without one */
  encounter: StreamState<EventLine>;
  /** Combatants of the running encounter by pid, for the lines' pictures */
  encounterCombatants: ReadonlyMap<string, Combatant>;
  reload: () => void;
}

export function useCampaignStreams(campaignId: string, userId: string, encounters: boolean, dictionary: TranslationDictionary): CampaignStreams {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [locked, setLocked] = useState(false);
  const [chat, setChat] = useState<StreamState<ChatEntry>>(NOT_LOADED);
  const [rolls, setRolls] = useState<StreamState<StreamRoll>>(NOT_LOADED);
  const fight = useRunningFight(campaignId, encounters ? identity : null);
  const encounter = fight.loaded;
  const [run, setRun] = useState(0);
  const reload = useCallback(() => setRun((count) => count + 1), []);

  const checkIdentity = useCallback(() => {
    void loadIdentityState(userId).then((state) => {
      if (state.state === 'unlocked') setIdentity(state.identity);
      setLocked(state.state !== 'unlocked');
    });
  }, [userId]);
  useEffect(() => {
    checkIdentity();
    return onIdentityUnlocked(checkIdentity);
  }, [checkIdentity]);

  useRealtime(campaignId, LIVE_TABLES, reload, { enabled: identity !== null, throttleMs: 300 });

  useEffect(() => {
    if (!identity) return;
    let active = true;
    void Promise.allSettled([loadChat(campaignId, identity), loadRolls(campaignId, identity)]).then(([loadedChat, loadedRolls]) => {
      if (loadedChat.status === 'rejected') console.error('[cockpit] Loading the chat failed:', loadedChat.reason);
      if (loadedRolls.status === 'rejected') console.error('[cockpit] Loading the rolls failed:', loadedRolls.reason);
      if (!active) return;
      setChat((before) => afterLoad(before, loadedChat));
      setRolls((before) => afterLoad(before, loadedRolls));
    });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);

  // The words for a fight's events load only while one runs
  const fighting = !!encounter?.encounter;
  const [lines, setLines] = useState<typeof import('./encounterLines') | null>(null);
  const [linesFailed, setLinesFailed] = useState(false);
  useEffect(() => {
    if (!fighting || lines) return;
    let active = true;
    import('./encounterLines')
      .then((loaded) => active && setLines(loaded))
      .catch((err: unknown) => {
        console.error('[cockpit] Loading the lines of the fight failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setLinesFailed(true);
      });
    return () => {
      active = false;
    };
  }, [fighting, lines, run]);
  const encounterLines = useMemo(() => (encounter?.encounter && lines ? lines.encounterLines(encounter, userId, dictionary) : []), [encounter, lines, userId, dictionary]);
  const encounterCombatants = useMemo(() => (encounter?.encounter && lines ? lines.encounterCombatants(encounter) : new Map<string, Combatant>()), [encounter, lines]);

  const known = !encounters || (encounter !== null && (!fighting || lines !== null));
  const encounterState = useMemo(() => ({ list: known ? encounterLines : null, failed: fight.failed || linesFailed }), [known, encounterLines, fight.failed, linesFailed]);

  const shownRolls = useMemo(() => ({ ...rolls, list: rolls.list?.filter(showsInStream) ?? null }), [rolls]);
  return { identity, locked, chat, rolls: shownRolls, rollMessages: rolls.list, encounter: encounterState, encounterCombatants, reload };
}
