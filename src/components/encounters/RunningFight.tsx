/**
 * The running fight on the encounters page (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): the row at
 * the top with the way to the fight and Pause. Only DM roles see it; players
 * are taken to the fight.
 */
import { useState } from 'react';
import { later } from '../base/Later';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { cardSides } from '../../lib/encounters/card';
import { encounterErrorText, encounterErrorTone } from '../../lib/encounters/client';
import { pauseEncounter } from '../../lib/encounters/sending';
import { fightPill } from '../../lib/encounters/pill';
import { turnAfter, type Authority, type EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import FightRow, { againstText, FIGHT_LIST } from './FightRow';
import ActionMenu from '../base/ActionMenu';
import type { CharacterPicture } from './useCharacterPortraits';

/** Closes when it can't load, so the next click asks for it again (browsers that keep the failure offer to load the page again) */
const PauseDialog = later(() => import('./PauseDialog'));

interface RunningFightProps {
  dictionary: TranslationDictionary;
  campaignId: string;
  userId: string;
  encounterId: string;
  state: EncounterState;
  authority: Authority;
  href: string;
  portraits: ReadonlyMap<string, CharacterPicture>;
  onChanged: () => void;
}

export default function RunningFight({ dictionary, campaignId, userId, encounterId, state, authority, href, portraits, onChanged }: RunningFightProps) {
  const t = dictionary.encounters;
  const pill = fightPill(state, authority, userId);
  const sides = cardSides(state.combatants);
  const following = pill?.closing ? null : turnAfter(state);
  const next = following && following.pid !== state.turn ? state.combatants.find((item) => item.pid === following.pid) : undefined;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const pause = async () => {
    setBusy(true);
    try {
      await pauseEncounter(campaignId, encounterId);
      showToast(t.pause.done);
      setAsking(false);
    } catch (err) {
      console.error('[encounters] Pausing failed:', err);
      showToast(encounterErrorText(err, t.pause.failed), encounterErrorTone(err));
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  return (
    <>
      <ul className={FIGHT_LIST}>
        <FightRow
          dictionary={dictionary}
          status="running"
          title={pill?.title || t.run.untitled}
          facts={[pill && pill.round > 0 ? formatMessage(t.pill.round, { round: pill.round }) : t.card.start]}
          meta={[pill?.closing ? t.pill.closing : pill?.turnName ? formatMessage(t.pill.turn, { name: pill.turnName }) : againstText(sides.opponents, false, dictionary), ...(pill?.turnName && next ? [formatMessage(t.card.upNext, { name: next.name })] : []), ...(state.brief?.place ? [state.brief.place] : [])]}
          image={sides.lead?.image ?? null}
          party={sides.party}
          portraits={portraits}
          actions={
            <>
              <a className="realm-btn realm-btn--sm" href={href}>
                {t.stage.join}
              </a>
              <ActionMenu label={formatMessage(t.pause.menu, { title: pill?.title || t.run.untitled })} busy={busy} items={[{ id: 'pause', label: t.pause.action, icon: 'circle-pause', onSelect: () => setAsking(true) }]} />
            </>
          }
        />
      </ul>
      {asking && <PauseDialog open state={state} dictionary={dictionary} busy={busy} onClose={() => setAsking(false)} onPause={() => void pause()} />}
    </>
  );
}
