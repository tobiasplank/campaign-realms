/**
 * The running fight on the encounters page (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): the wide card at
 * the top with the way to the fight and Pause. Only DM roles see it; players
 * are taken to the fight.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { cardSides } from '../../lib/encounters/card';
import { encounterErrorText, encounterErrorTone } from '../../lib/encounters/client';
import { pauseEncounter } from '../../lib/encounters/sending';
import { fightPill } from '../../lib/encounters/pill';
import { nextTurn, type Authority, type EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import FightCard, { FightSides } from './FightCard';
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
  portraits: ReadonlyMap<string, CharacterPicture>;
  href: string;
  onChanged: () => void;
}

export default function RunningFight({ dictionary, campaignId, userId, encounterId, state, authority, portraits, href, onChanged }: RunningFightProps) {
  const t = dictionary.encounters;
  const pill = fightPill(state, authority, userId);
  const following = nextTurn(state);
  const next = following && following.pid !== state.turn ? state.combatants.find((item) => item.pid === following.pid) : undefined;
  const sides = cardSides(state.combatants);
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
      <FightCard
        wide
        dictionary={dictionary}
        status="running"
        title={pill?.title || t.run.untitled}
        place={state.brief?.place}
        meta={[
          pill && pill.round > 0 ? formatMessage(t.pill.round, { round: pill.round }) : t.card.start,
          ...(pill?.closing ? [t.pill.closing] : pill?.turnName ? [<strong key="turn" className="text-fg">{formatMessage(t.pill.turn, { name: pill.turnName })}</strong>] : []),
          ...(next ? [formatMessage(t.card.upNext, { name: next.name })] : []),
        ]}
        image={sides.lead?.image ?? null}
        sides={<FightSides party={sides.party} opponents={sides.opponents} unknown={false} portraits={portraits} dictionary={dictionary} />}
        actions={
          <>
            <a className="realm-btn realm-btn--primary realm-btn--sm" href={href}>
              <Icon name="arrow-right" />
              {t.stage.join}
            </a>
            <Button size="sm" variant="secondary" icon="circle-pause" busy={busy} onClick={() => setAsking(true)}>
              {t.pause.action}
            </Button>
          </>
        }
      />
      {asking && <PauseDialog open state={state} dictionary={dictionary} busy={busy} onClose={() => setAsking(false)} onPause={() => void pause()} />}
    </>
  );
}
