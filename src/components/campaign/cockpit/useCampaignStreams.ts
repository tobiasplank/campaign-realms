/**
 * The campaign's message streams for the cockpit chat and the dashboard
 * board (phase P5a; plan 20261215_plan_play_streams_and_casting.md, phase
 * P5): chat, dice stream and the running encounter's events, decrypted in
 * the browser once the vault is unlocked and reloaded live.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/encounters';
import '../../../i18n/parts/vocabulary';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { loadChat, type ChatEntry } from '../../../lib/campaign/chat';
import { loadRolls, type StreamRoll } from '../../../lib/campaign/rollStream';
import { describeEncounter, type EventLine } from '../../../lib/encounters/describe';
import { stateOf } from '../../../lib/encounters/openedFights';
import type { Combatant } from '../../../lib/encounters/state';
import { useRunningFight } from '../../../lib/encounters/useRunningFight';
import { onIdentityUnlocked } from '../../../lib/realtime/events';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const LIVE_TABLES = ['campaign_messages', 'campaign_keys'] as const;

export interface CampaignStreams {
  identity: Identity | null;
  /** The keys were looked up and aren't unlocked */
  locked: boolean;
  /** Null while loading */
  chat: ChatEntry[] | null;
  rolls: StreamRoll[] | null;
  encounterLines: EventLine[];
  /** Combatants of the running encounter by pid, for the lines' pictures */
  encounterCombatants: ReadonlyMap<string, Combatant>;
  failed: boolean;
  reload: () => void;
}

export function useCampaignStreams(campaignId: string, userId: string, encounters: boolean, dictionary: TranslationDictionary): CampaignStreams {
  const t = dictionary.cockpitChat;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [locked, setLocked] = useState(false);
  const [chat, setChat] = useState<ChatEntry[] | null>(null);
  const [rolls, setRolls] = useState<StreamRoll[] | null>(null);
  const fight = useRunningFight(campaignId, encounters ? identity : null);
  const encounter = fight.loaded;
  const [failed, setFailed] = useState(false);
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
    Promise.all([loadChat(campaignId, identity), loadRolls(campaignId, identity)])
      .then(([loadedChat, loadedRolls]) => {
        if (!active) return;
        setChat(loadedChat);
        setRolls(loadedRolls);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[cockpit] Loading the chat failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);

  const encounterLines = useMemo(
    () => (encounter?.encounter ? describeEncounter(encounter.events, encounter.authority, t.encounter, dictionary.encounters.run.health, dictionary.encounters.attack.outcomes, dictionary.vocabulary.conditions, dictionary.rules.abilities, dictionary.characters.sheet.actions, (type) => (type ? dictionary.encounters.run.unknownKinds[type] : dictionary.encounters.run.unknownCreature)) : []),
    [encounter, t.encounter, dictionary.encounters.run, dictionary.encounters.attack.outcomes, dictionary.vocabulary.conditions, dictionary.rules.abilities, dictionary.characters.sheet.actions],
  );

  const encounterCombatants = useMemo(() => new Map(encounter?.encounter ? stateOf(encounter).combatants.map((item) => [item.pid, item] as const) : []), [encounter]);

  // The fight's lines come with the first chat, so the list is drawn once; a failing fight must not hide the chat
  const ready = !encounters || fight.loaded !== null || fight.failed;

  return { identity, locked, chat: ready ? chat : null, rolls: ready ? rolls : null, encounterLines, encounterCombatants, failed, reload };
}
