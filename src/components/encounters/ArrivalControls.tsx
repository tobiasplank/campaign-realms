/**
 * DM roles in a running fight: when someone comes, comes back or whether at
 * all (plan documentation/20261221_plan_next_stage/05_pursuits_and_factions.md,
 * phase 6, house rule). What is sent follows from the newest state, since
 * another DM role may have announced or moved them meanwhile.
 */
import { useState } from 'react';
import '../../styles/fight.css';
import '../../i18n/parts/arrivals';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import { bringNow, isReserved, moveArrival, reserveJoins } from '../../lib/encounters/arrivals';
import { rollInitiative } from '../../lib/encounters/events';
import type { Arrival } from '../../lib/encounters/latecomers';
import type { Combatant } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import Button from '../base/Button';
import Tag from '../base/Tag';
import ArrivalFields from './ArrivalFields';
import type { Fight } from './fightActions';

/** Rounds from now that stand there at first */
const SUGGESTED = 2;

export default function ArrivalControls({ fight, item, onClose }: { fight: Fight; item: Combatant; onClose: () => void }) {
  const { dictionary, lang, busy, full, pcSpeed, sheetMod, sendNewest } = fight;
  const t = dictionary.arrivals;
  const secret = isReserved(full, item.pid);
  const from = Math.max(1, full.round);
  const coming = item.away && (item.arrives !== null || !item.there);
  const stored: Arrival = { round: item.arrives ?? from + SUGGESTED, announced: !secret };
  const [draft, setDraft] = useState<Arrival | null>(null);
  const label = `arrive:${item.pid}`;
  const shown = draft ?? stored;
  const isChanged = shown.round !== item.arrives || shown.announced !== stored.announced;
  const close = () => {
    setDraft(null);
    onClose();
  };
  const apply = async () => {
    if (await sendNewest(label, (newest) => (shown.announced && isReserved(newest, item.pid) ? reserveJoins(newest, [item.pid], shown.round) : moveArrival(newest, [item.pid], shown.round)))) setDraft(null);
  };
  return (
    <section className="space-y-3" aria-label={formatMessage(t.comesLaterNamed, { name: item.name })}>
      <h4 className="realm-fight-heading">
        {t.title} <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
      </h4>
      <ArrivalFields dictionary={dictionary} lang={lang} from={from} value={shown} onChange={setDraft} secret={secret} speed={(item.characterId ? pcSpeed.get(item.characterId) : item.chase?.speed) ?? null} />
      {(isChanged || !coming) && (
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={close}>{dictionary.ui.cancel}</Button>
          <Button variant="primary" busy={busy === label} disabled={busy !== null} onClick={() => void apply()}>
            {t.apply}
          </Button>
        </div>
      )}
      {coming && (
        <div className="flex flex-wrap justify-center gap-2">
          <Button disabled={busy !== null} onClick={() => void sendNewest(label, (newest) => bringNow(newest, item.pid, (other) => rollInitiative(sheetMod(other) ?? other.initMod)))}>
            {t.bringNow}
          </Button>
          {item.arrives !== null && (
            <Button disabled={busy !== null} onClick={() => void sendNewest(label, (newest) => moveArrival(newest, [item.pid], null)).then((sent) => sent && close())}>
              {t.never}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
