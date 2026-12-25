/**
 * Sends the end of a pursuit and waits for what became of it (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): only the first end counts, so a second window learns that
 * it came too late and never ends the encounter over the other's decision.
 * Every fight has this hook, so its text stands with those of the fights: the
 * texts of the pursuits load only with a pursuit.
 */
import { useEffect, useState } from 'react';
import '../../i18n/parts/encounters';
import { appendEvents, encounterErrorText } from '../../lib/encounters/client';
import type { ChaseOffEvent } from '../../lib/encounters/events';
import { showToast } from '../../lib/ui/toast';
import type { fightActions } from './fightActions';
import type { FightState } from './useFight';

/** What follows once the end counts: the encounter ends, with or without the way to the distribution */
type After = 'end' | 'loot';

export function usePursuitEnd({ dictionary, campaignId, keys, loaded, full, setBusy, onChanged, t }: FightState, end: ReturnType<typeof fightActions>['end']) {
  const [sent, setSent] = useState<{ seq: number; after: After | null } | null>(null);
  const read = loaded.events.at(-1)?.seq ?? 0;

  useEffect(() => {
    if (!sent || read < sent.seq) return;
    setSent(null);
    if (!full.chaseMarks.some((mark) => mark.kind === 'end' && mark.seq === sent.seq)) showToast(dictionary.encounters.run.pursuitOver);
    else if (sent.after) void end(sent.after === 'loot');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once, when the sent event was read
  }, [sent, read]);

  /** Resolves to whether the end was stored */
  return async (event: ChaseOffEvent, after: After | null = null): Promise<boolean> => {
    setBusy('chaseoff');
    try {
      const seq = await appendEvents(campaignId, loaded.encounter.id, keys, [{ scope: 'all', event }]);
      setSent({ seq, after });
      return true;
    } catch (err) {
      console.error('[encounters] Ending the pursuit failed:', err);
      showToast(encounterErrorText(err, t.sendFailed), 'danger');
      return false;
    } finally {
      setBusy(null);
      onChanged();
    }
  };
}
