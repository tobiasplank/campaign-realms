/**
 * Hidden DM rolls in the fight (S3; switched by DM roles during the fight
 * since P8.3, plan 20261219_plan_ui_feedback_round.md). Every member follows
 * a switch live: the campaign row's realtime signal reloads the flag.
 */
import { useCallback, useState } from 'react';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { loadHiddenRolls, saveHiddenRolls } from '../../lib/encounters/settings';
import { showToast } from '../../lib/ui/toast';

export function useHiddenRolls(campaignId: string, initial: boolean, failedText: string): [boolean, (on: boolean) => Promise<void>] {
  const [hiddenRolls, setHiddenRolls] = useState(initial);
  const reload = useCallback(() => {
    loadHiddenRolls(campaignId)
      .then(setHiddenRolls)
      .catch((err: unknown) => console.error('[encounters] Reading hidden rolls failed:', err));
  }, [campaignId]);
  useRealtime(campaignId, ['campaigns'], reload, { throttleMs: 1000 });

  const change = useCallback(
    async (on: boolean) => {
      setHiddenRolls(on);
      try {
        setHiddenRolls(await saveHiddenRolls(campaignId, on));
      } catch (err) {
        console.error('[encounters] Saving hidden rolls failed:', err);
        setHiddenRolls(!on);
        showToast(failedText, 'danger');
      }
    },
    [campaignId, failedText],
  );
  return [hiddenRolls, change];
}
