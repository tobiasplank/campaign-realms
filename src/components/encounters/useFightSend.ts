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
import { isFightStale } from '../../lib/encounters/liveFight';
import { appendEvents, movesCourse } from '../../lib/encounters/sending';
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
      await appendEvents(campaignId, loaded.encounter.id, keys, events);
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

  return { busy, setBusy, mayAct, course, send };
}
