/**
 * Sends the end of a pursuit and waits for what became of it (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): only the first end counts, so a second window learns that
 * it came too late and never ends the encounter over the other's decision.
 * An end whose answer got lost still counts once it is read, and what was to
 * follow follows then.
 * Every fight has this hook, so its text stands with those of the fights: the
 * texts of the pursuits load only with a pursuit.
 */
import { useEffect, useState } from 'react';
import '../../i18n/parts/encounters';
import { encounterErrorText, encounterErrorTone } from '../../lib/encounters/client';
import { appendEvents } from '../../lib/encounters/sending';
import type { ChaseOffEvent } from '../../lib/encounters/events';
import { sentEndResult, type AfterPursuit, type SentEnd } from '../../lib/encounters/pursuitSent';
import { showToast } from '../../lib/ui/toast';
import type { fightActions } from './fightActions';
import type { FightState } from './useFight';

export function usePursuitEnd({ dictionary, campaignId, userId, keys, loaded, full, mayAct, setBusy, onChanged, t }: FightState, end: ReturnType<typeof fightActions>['end']) {
  const [sent, setSent] = useState<{ from: number; ends: readonly SentEnd[] } | null>(null);
  const read = loaded.events.at(-1)?.seq ?? 0;

  useEffect(() => {
    if (!sent) return;
    const result = sentEndResult(sent.ends, sent.from, loaded.events, full, userId);
    if (result === 'waiting') return;
    setSent(null);
    if (result === 'late') {
      // An end that never arrived is no news once somebody else ends the pursuit
      if (sent.ends.at(-1)?.seq !== null) showToast(dictionary.encounters.run.pursuitOver);
    } else if (result.after) void end(result.after === 'loot');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked when an end was sent and when events were read
  }, [sent, read]);

  /** Resolves to whether the end was stored */
  return async (event: ChaseOffEvent, after: AfterPursuit | null = null): Promise<boolean> => {
    if (!mayAct()) return false;
    const remember = (seq: number | null) => setSent((earlier) => ({ from: earlier?.from ?? read, ends: [...(earlier?.ends ?? []), { event, after, seq }] }));
    setBusy('chaseoff');
    try {
      remember(await appendEvents(campaignId, loaded.encounter.id, keys, [{ scope: 'all', event }], full));
      return true;
    } catch (err) {
      console.error('[encounters] Ending the pursuit failed:', err);
      remember(null);
      showToast(encounterErrorText(err, t.sendFailed), encounterErrorTone(err));
      return false;
    } finally {
      setBusy(null);
      onChanged();
    }
  };
}
