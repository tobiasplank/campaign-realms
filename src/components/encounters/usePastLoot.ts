/**
 * What DM roles do with the reward of a past fight (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): hand it out, or
 * skip it, for the cards, the history and the end screen of a fight. Skipping
 * asks nothing, it can still be handed out afterwards.
 */
import { useState } from 'react';
import { encounterErrorText, encounterErrorTone } from '../../lib/encounters/client';
import { skipFightLoot } from '../../lib/encounters/pastFights';
import type { EncounterReport } from '../../lib/encounters/report';
import { StatBlocksError } from '../../lib/companions/creatures';
import { storeLootPrefill } from '../../lib/items/lootPrefill';
import { codeFile, CodeFileError } from '../../lib/ui/codeFile';
import { showLastingToast, showToast } from '../../lib/ui/toast';
import { reloadPage } from '../../lib/ui/unsavedText';
import { lootHref } from './encounterPages';
import type { FightManagerInput } from './useFightManager';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';

export function usePastLoot(input: Omit<FightManagerInput, 'portraits' | 'isDm'>) {
  const { dictionary, campaignId, campaignBase, keys } = input;
  const t = dictionary.encounters.reward;
  /** The fight something is done for; every button waits meanwhile */
  const [working, setWorking] = useState<string | null>(null);

  const distribute = async (fightId: string, report: Pick<EncounterReport, 'title' | 'result' | 'fighters'> | undefined) => {
    if (!keys || working) return;
    setWorking(fightId);
    try {
      const { preparePastLoot } = await codeFile(() => import('./pastLoot'));
      const outcome = await preparePastLoot({ ...input, keys }, fightId, report);
      if (outcome.state === 'ready') window.location.assign(lootHref(campaignBase));
      else if (outcome.state === 'gone') {
        const byHand = () => {
          storeLootPrefill(campaignId, outcome.byHand);
          window.location.assign(lootHref(campaignBase));
        };
        showLastingToast(t.gone, { label: t.byHand, run: byHand }, 'warning');
      }
      else showToast(t.locked, 'warning');
    } catch (err) {
      console.error('[encounters] Opening the distribution of a past fight failed:', err);
      if (err instanceof CodeFileError) showLastingToast(dictionary.encounters.loot.itemsFailed, { label: dictionary.ui.reload, run: reloadPage }, 'danger');
      else showToast(err instanceof StatBlocksError ? dictionary.srdEntry.errors.statBlocksFailed : dictionary.encounters.loot.prepareFailed, 'danger');
    } finally {
      setWorking(null);
    }
  };

  const skip = async (fightId: string) => {
    if (working) return;
    setWorking(fightId);
    try {
      await skipFightLoot(campaignId, fightId);
      showToast(t.skippedToast);
    } catch (err) {
      console.error('[encounters] Skipping the reward failed:', err);
      showToast(encounterErrorText(err, t.skipFailed), encounterErrorTone(err));
    } finally {
      // Also after a refusal: someone else handed it out meanwhile
      input.onChanged();
      setWorking(null);
    }
  };
  return { distribute, skip, working };
}
