/**
 * The one way to send events to the running fight (split from useFight.ts),
 * for its own page and for a map that shows it (plan
 * documentation/20261227_plan_map_figures.md, 4.1): one thing at a time,
 * never from an outdated state, and nothing that moves the fight on while
 * public events are locked here.
 */
import { useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { encounterErrorText, encounterErrorTone, readsCourse, type LoadedEncounter, type OutgoingEvent } from '../../lib/encounters/client';
import { fightSnapshot, isFightStale, reloadedFight } from '../../lib/encounters/liveFight';
import { appendEvents, movesCourse } from '../../lib/encounters/sending';
import { stateOf } from '../../lib/encounters/openedFights';
import { loadFightSettings } from '../../lib/encounters/settings';
import type { EncounterState } from '../../lib/encounters/state';
import { turnEndEvents } from '../../lib/encounters/turnEnd';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

export interface FightSendProps {
  dictionary: Pick<TranslationDictionary, 'encounters'>;
  campaignId: string;
  userId: string;
  keys: CampaignKeys;
  loaded: LoadedEncounter & { encounter: NonNullable<LoadedEncounter['encounter']> };
  /** The newest state could not be loaded: everything stays readable, but nobody acts on what may be old */
  stale: boolean;
  onChanged: () => void;
}

export function useFightSend({ dictionary, campaignId, userId, keys, loaded, stale, onChanged }: FightSendProps) {
  const t = dictionary.encounters.run;
  const [sending, setBusy] = useState<string | null>(null);
  // One lock for buttons and for what the browser does by itself
  const busy = sending ?? (stale ? 'stale' : null);

  /** False, with a note, while the newest state is missing; asked at the moment of sending, since a load can fail in between */
  const mayAct = (): boolean => {
    if (!isFightStale(campaignId, userId)) return true;
    showToast(dictionary.encounters.staleLocked, 'warning');
    return false;
  };

  /** False while public events of the fight are locked here: nothing that moves it on may come from this browser */
  const course = readsCourse(loaded);

  /** Appends events; resolves to whether they were stored */
  const send = async (label: string, events: OutgoingEvent[]): Promise<boolean> => {
    if (!mayAct()) return false;
    // The buttons are off as well; this covers the rest, such as the order of the list
    if (!course && movesCourse(events)) {
      showToast(formatMessage(t.unreadable, { count: loaded.unreadable }), 'warning');
      return false;
    }
    setBusy(label);
    try {
      await appendEvents(campaignId, loaded.encounter.id, keys, events, stateOf(loaded));
      onChanged();
      return true;
    } catch (err) {
      console.error('[encounters] Sending failed:', err);
      showToast(encounterErrorText(err, t.sendFailed), encounterErrorTone(err));
      onChanged();
      return false;
    } finally {
      setBusy(null);
    }
  };

  /** Reads the newest state first and sends what follows from that one: for what another DM role may have changed meanwhile. True also when nothing is left to say */
  const sendNewest = async (label: string, eventsOf: (newest: EncounterState) => OutgoingEvent[]): Promise<boolean> => {
    setBusy(label);
    try {
      await reloadedFight(campaignId, userId);
      if (!mayAct()) return false;
      const newest = fightSnapshot(campaignId, userId).loaded;
      if (!newest || newest.encounter?.id !== loaded.encounter.id || !readsCourse(newest)) return false;
      const state = stateOf(newest);
      const events = state.ended ? [] : eventsOf(state);
      if (events.length === 0) return true;
      await appendEvents(campaignId, loaded.encounter.id, keys, events, state);
      // Nothing else is sent before this browser has read it
      await reloadedFight(campaignId, userId);
      return true;
    } catch (err) {
      console.error('[encounters] Sending failed:', err);
      showToast(encounterErrorText(err, t.sendFailed), encounterErrorTone(err));
      onChanged();
      return false;
    } finally {
      setBusy(null);
    }
  };

  /** Ends the running turn; `state` is the whole one (`stateOf`), who may do it says `mayEndTurn` */
  const endTurn = async (state: EncounterState): Promise<void> => {
    if (!mayAct()) return;
    setBusy('turn');
    let events: OutgoingEvent[];
    try {
      events = await turnEndEvents(state, async () => (await loadFightSettings(campaignId)).hiddenRolls);
    } catch (err) {
      console.error('[encounters] Reading hidden rolls failed:', err);
      showToast(t.sendFailed, 'danger');
      return;
    } finally {
      setBusy(null);
    }
    if (events.length > 0) await send('turn', events);
  };

  return { busy, setBusy, mayAct, course, send, sendNewest, endTurn };
}
