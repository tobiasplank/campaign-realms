/**
 * What the campaign sets for its fights, as every open page follows it live:
 * the campaign row's realtime signal reloads it. Hidden DM rolls (S3) are
 * switched by DM roles during the fight (P8.3, plan
 * 20261219_plan_ui_feedback_round.md), the seconds for a reaction and the
 * numbers of pursuits in the campaign settings.
 */
import { useCallback, useEffect, useState } from 'react';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { FightSettings } from '../../lib/encounters/settings';
import { showToast } from '../../lib/ui/toast';

/** Reads and writes come after the page stands ([ARCH-6]) */
const settingsWire = () => import('../../lib/encounters/settings');

export function useFightSettings(campaignId: string, { hiddenRolls, reactionSeconds, pursuitRules }: FightSettings, failedText: string): FightSettings & { changeHiddenRolls: (on: boolean) => Promise<void> } {
  const [settings, setSettings] = useState<FightSettings>({ hiddenRolls, reactionSeconds, pursuitRules });
  const reload = useCallback(() => {
    settingsWire()
      .then(({ loadFightSettings }) => loadFightSettings(campaignId))
      .then(setSettings)
      .catch((err: unknown) => console.error('[encounters] Reading the settings of fights failed:', err));
  }, [campaignId]);
  // At hand before the first turn ends, also when a new version replaces the files meanwhile
  useEffect(() => void settingsWire().catch(() => undefined), []);
  useRealtime(campaignId, ['campaigns'], reload, { throttleMs: 1000 });

  const changeHiddenRolls = useCallback(
    async (on: boolean) => {
      const show = (value: boolean) => setSettings((now) => ({ ...now, hiddenRolls: value }));
      show(on);
      try {
        show(await (await settingsWire()).saveHiddenRolls(campaignId, on));
      } catch (err) {
        console.error('[encounters] Saving hidden rolls failed:', err);
        show(!on);
        showToast(failedText, 'danger');
      }
    },
    [campaignId, failedText],
  );
  return { ...settings, changeHiddenRolls };
}
