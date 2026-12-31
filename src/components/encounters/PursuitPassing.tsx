/**
 * Someone ran past a creature at the side of the way: whoever runs it is
 * asked for an Opportunity Attack (plan 20261221/05, section 5 and phase 4,
 * release 2; house rule). The answer "let pass" stays in this window.
 */
import { useState } from 'react';
import '../../i18n/parts/chase';
import '../../i18n/parts/encounters';
import { rollAttack } from '../../lib/encounters/actions';
import type { Passing } from '../../lib/encounters/complications';
import { actionKind, ATTACK_NAME_MAX, type AttackOption } from '../../lib/encounters/events';
import type { AttackRecord } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import { clip } from '../../lib/validate';
import Button from '../base/Button';
import SegmentedControl from '../base/SegmentedControl';
import ActionResult from './ActionResult';
import type { Fight } from './fightActions';
import CombatantAvatar from './CombatantAvatar';
import SceneHead from './SceneHead';
import '../../styles/fight.css';

const keyOf = ({ by, runner, seq }: Passing) => `${by}:${runner}:${seq}`;

function PassingCard({ fight, passing, onClose }: { fight: Fight; passing: Passing; onClose: () => void }) {
  const { dictionary, state, busy, send, say, pcAttacks, portraits } = fight;
  const t = dictionary.chase.passing;
  const [name, setName] = useState<string | null>(null);
  const by = state.combatants.find((item) => item.pid === passing.by);
  if (!by) return null;
  const all = by.characterId ? (pcAttacks.get(by.characterId) ?? []) : by.attacks;
  // An Opportunity Attack is one melee attack
  const options = all.filter((option) => option.cost === undefined && !option.ranged && actionKind(option) === 'attack');
  const chosen = options.find((option) => option.name === name) ?? options[0];
  const attack = (option: AttackOption) => {
    const named = { ...option, name: clip(formatMessage(dictionary.encounters.attack.opportunityName, { weapon: option.name }), ATTACK_NAME_MAX) };
    // It names the run, so that it counts once when two DM roles answer
    void send('passing', [{ scope: 'all', event: { ...rollAttack(passing.by, passing.runner, named, 'normal', { cost: 'reaction' }, undefined, true), run: passing.seq } }]);
  };
  const id = `passing-${passing.seq}-${passing.by}`;
  return (
    <section className="realm-surface space-y-4 p-4" aria-labelledby={id} role="status">
      <SceneHead id={id} picture={<CombatantAvatar combatant={by} portraits={portraits} size="md" plain className="realm-fight-portrait" />} title={say(t.title, { runner: passing.runner, by: passing.by })} note={say(options.length > 0 ? t.note : t.unarmed, { by: passing.by })} />
      {options.length > 1 && <SegmentedControl label={t.weapon} value={chosen.name} options={options.map((option) => ({ value: option.name, label: option.name }))} onChange={setName} />}
      <div className="realm-chase-actions">
        {chosen && (
          <Button variant="primary" icon="swords" busy={busy === 'passing'} disabled={busy !== null} onClick={() => attack(chosen)}>
            {t.attack}
          </Button>
        )}
        <Button disabled={busy !== null} onClick={onClose}>
          {t.letPass}
        </Button>
      </div>
    </section>
  );
}

interface PursuitPassingProps {
  fight: Fight;
  passings: readonly Passing[];
  /** Attacks made that way, with their damage to roll */
  strikes: readonly AttackRecord[];
}

export default function PursuitPassing({ fight, passings, strikes }: PursuitPassingProps) {
  const { dictionary, say, busy, rollDamage } = fight;
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  return (
    <>
      {passings
        .filter((passing) => !closed.has(keyOf(passing)))
        .map((passing) => (
          <PassingCard key={keyOf(passing)} fight={fight} passing={passing} onClose={() => setClosed((all) => new Set(all).add(keyOf(passing)))} />
        ))}
      {strikes.length > 0 && (
        <ul className="realm-surface realm-list-rule" aria-live="polite">
          {strikes.map((record) => (
            <ActionResult key={`${record.seq}:${record.target}`} record={record} dictionary={dictionary} say={say} busy={busy !== null} onDamage={rollDamage} />
          ))}
        </ul>
      )}
    </>
  );
}
