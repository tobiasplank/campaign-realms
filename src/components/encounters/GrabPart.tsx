/**
 * Grapple, Shove and tearing loose in the fight's action panel (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4; SRD 5.2.1): the cards among the actions, and the target with what a
 * Shove does. Loads with the panel's first use; what the events do stands in
 * foldGrabs.ts.
 */
import { useState } from 'react';
import '../../i18n/parts/characters';
import '../../i18n/parts/chase';
import type { TranslationDictionary } from '../../i18n/en';
import type { OutgoingEvent } from '../../lib/encounters/client';
import type { AttackOption } from '../../lib/encounters/events';
import { grabEvent, tearEvent } from '../../lib/encounters/grabbing';
import { exhaustionPenalty, type ChaseValues } from '../../lib/encounters/pursuit';
import { BESIDE_FEET } from '../../lib/encounters/pursuitTrack';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import Button from '../base/Button';
import SegmentedControl from '../base/SegmentedControl';
import { ActionCard } from './ActionCards';
import TargetPicker, { type TargetNote } from './TargetPicker';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

export type GrabChoice = 'hold' | 'shove';

interface GrabPartProps {
  /** The cards among the actions, or the target once one is chosen */
  part: 'cards' | 'target';
  dictionary: TranslationDictionary;
  state: EncounterState;
  actor: Combatant;
  /** Pursuit values of the actor's sheet or stat block: the DC and the skill to tear loose */
  body: ChaseValues;
  /** Exhaustion of the actor: it lowers the roll */
  exhaustion: number;
  chosen: GrabChoice | null;
  pool: readonly Combatant[];
  isDm: boolean;
  portraits: ReadonlyMap<string, CharacterPicture>;
  busy: boolean;
  distance?: (from: string, to: string, option: AttackOption | null) => TargetNote | null;
  onChoose: (choice: GrabChoice) => void;
  onSend: (events: OutgoingEvent[]) => Promise<boolean>;
  /** The action is taken */
  onDone: () => void;
}

const BESIDE: AttackOption = { name: '', toHit: 0, damage: null, reach: BESIDE_FEET };

export default function GrabPart({ part, dictionary, state, actor, body, exhaustion, chosen, pool, isDm, portraits, busy, distance, onChoose, onSend, onDone }: GrabPartProps) {
  const t = dictionary.chase.grab;
  const tear = dictionary.chase.tear;
  const [target, setTarget] = useState<string | null>(null);
  const [way, setWay] = useState<'push' | 'prone'>('prone');
  const beside = formatMeasure(BESIDE_FEET, 'foot');
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? '';
  const send = (event: OutgoingEvent) => void onSend([event]).then((stored) => stored && onDone());

  if (part === 'cards') {
    return (
      <>
        {state.holds
          .filter((hold) => hold.target === actor.pid)
          .map((hold) => (
            <ActionCard
              key={`tear:${hold.by}`}
              icon="handshake"
              label={formatMessage(tear.cardOf, { name: nameOf(hold.by) })}
              detail={formatMessage(tear.detail, { dc: hold.dc })}
              pressed={false}
              disabled={busy}
              onClick={() => send({ scope: 'all', event: tearEvent(hold, body.run - exhaustionPenalty(exhaustion)) })}
            />
          ))}
        {state.holds
          .filter((hold) => hold.by === actor.pid)
          .map((hold) => (
            <ActionCard key={`go:${hold.target}`} icon="handshake" label={formatMessage(t.letGo, { name: nameOf(hold.target) })} detail={null} pressed={false} disabled={busy} onClick={() => send({ scope: 'all', event: { t: 'letgo', by: actor.pid, target: hold.target } })} />
          ))}
        {body.grab !== undefined && (
          <>
            <ActionCard icon="handshake" label={t.hold} detail={formatMessage(t.holdDetail, { dc: body.grab })} pressed={chosen === 'hold'} disabled={busy} onClick={() => onChoose('hold')} />
            <ActionCard icon="swap" label={t.shove} detail={formatMessage(t.shoveDetail, { distance: beside, dc: body.grab })} pressed={chosen === 'shove'} disabled={busy} onClick={() => onChoose('shove')} />
          </>
        )}
      </>
    );
  }
  if (chosen === null || body.grab === undefined) return null;
  const dc = body.grab;
  const aimed = pool.some((item) => item.pid === target) ? target : null;
  return (
    <>
      <div>
      <h3 className="realm-fight-heading realm-fight-heading--action">{chosen === 'hold' ? t.hold : t.shove}</h3>
      <p className="text-sm text-fg-secondary">{t.sizeHint}</p>
      </div>
      <div className="space-y-1.5">
        <h4 className="text-sm font-bold text-fg">{formatMessage(t.targetWithin, { distance: beside })}</h4>
        <TargetPicker dictionary={dictionary} pool={pool} chosen={aimed ? [aimed] : []} isDm={isDm} portraits={portraits} label={formatMessage(t.targetWithin, { distance: beside })} single onToggle={setTarget} noteOf={distance && ((item) => distance(actor.pid, item.pid, BESIDE))} />
      </div>
      {chosen === 'shove' && (
        <SegmentedControl
          label={t.effect}
          value={way}
          options={[
            { value: 'push' as const, label: formatMessage(t.ways.push, { distance: beside }) },
            { value: 'prone' as const, label: t.ways.prone },
          ]}
          onChange={setWay}
        />
      )}
      <Button variant="primary" fullWidth icon={chosen === 'hold' ? 'handshake' : 'swap'} disabled={busy || aimed === null} onClick={() => aimed && send({ scope: 'all', event: grabEvent(state, actor.pid, aimed, dc, chosen === 'hold' ? 'hold' : way) })}>
        {chosen === 'hold' ? t.hold : t.shove}
      </Button>
    </>
  );
}
