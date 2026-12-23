/**
 * The campaign's message streams for the cockpit chat and the dashboard
 * board (phase P5a; plan 20261215_plan_play_streams_and_casting.md, phase
 * P5): chat, dice stream and the running encounter's events, decrypted in
 * the browser once the vault is unlocked and reloaded live.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { loadChat, type ChatEntry } from '../../../lib/campaign/chat';
import { loadRolls, type StreamRoll } from '../../../lib/campaign/rollStream';
import { describeEncounter, type EventLine } from '../../../lib/encounters/describe';
import { loadRunningEncounter, type LoadedEncounter } from '../../../lib/encounters/client';
import { deriveState, type Combatant } from '../../../lib/encounters/state';
import { onIdentityUnlocked } from '../../../lib/realtime/events';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const LIVE_TABLES = ['campaign_messages', 'campaign_keys'] as const;
const LIVE_TABLES_ENCOUNTERS = ['campaign_messages', 'campaign_keys', 'campaign_encounters', 'campaign_encounter_events'] as const;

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
  const [encounter, setEncounter] = useState<LoadedEncounter | null>(null);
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

  useRealtime(campaignId, encounters ? LIVE_TABLES_ENCOUNTERS : LIVE_TABLES, reload, { enabled: identity !== null, throttleMs: 300 });

  useEffect(() => {
    if (!identity) return;
    let active = true;
    // A failing encounter request must not hide the chat
    const running = encounters
      ? loadRunningEncounter(campaignId, identity).catch((err: unknown) => {
          console.error('[cockpit] Loading the encounter failed:', err);
          return null;
        })
      : Promise.resolve(null);
    Promise.all([loadChat(campaignId, identity), loadRolls(campaignId, identity), running])
      .then(([loadedChat, loadedRolls, loadedEncounter]) => {
        if (!active) return;
        setChat(loadedChat);
        setRolls(loadedRolls);
        setEncounter(loadedEncounter);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[cockpit] Loading the chat failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run, encounters]);

  const encounterLines = useMemo(
    () => (encounter?.encounter ? describeEncounter(encounter.events, encounter.authority, t.encounter, dictionary.encounters.run.health, dictionary.encounters.attack.outcomes, dictionary.contentWizard.vocabulary.conditions, dictionary.rules.abilities, dictionary.characters.sheet.actions, (type) => (type ? dictionary.encounters.run.unknownKinds[type] : dictionary.encounters.run.unknownCreature)) : []),
    [encounter, t.encounter, dictionary.encounters.run, dictionary.encounters.attack.outcomes, dictionary.contentWizard.vocabulary.conditions, dictionary.rules.abilities, dictionary.characters.sheet.actions],
  );

  const encounterCombatants = useMemo(() => new Map(encounter?.encounter ? deriveState(encounter.events, encounter.authority).combatants.map((item) => [item.pid, item] as const) : []), [encounter]);

  return { identity, locked, chat, rolls, encounterLines, encounterCombatants, failed, reload };
}
