/**
 * The reader's own character in a running fight (split from EncounterRun.tsx,
 * fix plan documentation/20261223_audit_2a_fixplan.md, S9; redesign, stage 7):
 * hit points as a red stroke, Armor Class, what lies upon it, and the plan for
 * the next turn. In columns they stand beside the turn, on narrow screens as
 * two short lines above it. Everything else opens with a tap. Whoever only
 * has dying characters sees the death saving throw alone (DyingFighters).
 */
import type { ReactNode } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightField';
import '../../i18n/parts/vocabulary';
import type { Combatant } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import Button from '../base/Button';
import Icon from '../base/Icon';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import { outLabel } from './ComeBack';
import HpStroke from './HpStroke';
import TurnNote from './TurnNote';
import '../../styles/fight.css';

interface OwnFightersProps {
  fight: Fight;
  /** Beside the turn, with headings */
  wide: boolean;
  /** Narrow: what a character still has this turn */
  economyOf?: (item: Combatant) => ReactNode;
  /** The death saving throw stands elsewhere already */
  dying?: boolean;
  onOpen: (pid: string) => void;
}

export default function OwnFighters({ fight, wide, economyOf, dying = false, onOpen }: OwnFightersProps) {
  const { ownInFight, ownPlay, dictionary, state } = fight;
  const several = ownInFight.length > 1;
  return ownInFight.map((item) => {
    const play = item.characterId ? ownPlay.get(item.characterId) : undefined;
    const note = play && !item.pc?.dead && <TurnNote dictionary={dictionary} play={play} name={several ? item.name : null} wide={wide} active={item.pid === state.turn} />;
    const values = <OwnValues fight={fight} item={item} named={several} wide={wide} dying={dying} onOpen={() => onOpen(item.pid)} />;
    return wide ? (
      <div key={item.pid} className="space-y-6">
        {note}
        <section className="space-y-2" aria-label={several ? formatMessage(dictionary.fightField.own.valuesOf, { name: item.name }) : dictionary.fightField.own.values}>
          <h3 className="realm-fight-heading">{several ? formatMessage(dictionary.fightField.own.valuesOf, { name: item.name }) : dictionary.fightField.own.values}</h3>
          {values}
        </section>
      </div>
    ) : (
      <div key={item.pid}>
        {values}
        <div className="realm-own-narrow">
          {economyOf?.(item)}
          {note}
        </div>
      </div>
    );
  });
}

/** Death saving throws as circles: golden ones are thrown */
function DeathSaves({ fight, saves }: { fight: Fight; saves: NonNullable<Combatant['pc']>['deathSaves'] }) {
  const t = fight.dictionary.fightField.own;
  return (
    <dl className="realm-surface realm-list-rule realm-death-saves">
      {([['successes', t.successes], ['failures', t.failures]] as const).map(([key, label]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>
            <span className="sr-only">{formatMessage(t.ofThree, { count: saves[key] })}</span>
            {[1, 2, 3].map((count) => (
              <i key={count} data-thrown={saves[key] >= count || undefined} aria-hidden="true" />
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Every character of the reader is down: their picture without color and the death saving throw, nothing else to choose (drawing b7-12) */
export function DyingFighters({ fight }: { fight: Fight }) {
  const { dictionary, ownInFight, portraits, busy, state, deathSave } = fight;
  const dying = ownInFight.filter((item) => item.pc?.dying);
  return dying.map((item, index) => {
    // Rolled on this turn: the button that ends it takes the lead (EncounterRun.tsx)
    const thrown = hasThrown(state, item.pid);
    return (
      <section key={item.pid} className="realm-dying" aria-label={item.name}>
        {index === 0 && <CombatantAvatar combatant={item} portraits={portraits} size="xl" plain className="realm-dying__picture" />}
        <h3 className="realm-fight-heading realm-dying__title">{ownInFight.length > 1 ? formatMessage(dictionary.fightField.own.dyingNamed, { name: item.name }) : dictionary.fightField.own.dyingTitle}</h3>
        <p className="text-sm text-fg-secondary">{dictionary.fightField.own.dying}</p>
        {item.pc && <DeathSaves fight={fight} saves={item.pc.deathSaves} />}
        <Button variant={thrown ? undefined : 'primary'} fullWidth icon="dices" disabled={busy !== null} onClick={() => deathSave(item)}>
          {fight.dictionary.encounters.status.rollDeathSave}
        </Button>
      </section>
    );
  });
}

/** Whether a character threw its death saving throw on the turn that runs */
export const hasThrown = (state: Fight['state'], pid: string): boolean => state.turn === pid && state.pcEffects.some((effect) => effect.pid === pid && effect.change === 'deathsave' && !effect.voided && effect.seq > state.turnSeq);

function OwnValues({ fight, item, named, wide, dying, onOpen }: { fight: Fight; item: Combatant; named: boolean; wide: boolean; dying: boolean; onOpen: () => void }) {
  const { dictionary, t, lang, state, pcArmor, busy, concentrationSave, deathSave } = fight;
  const names = dictionary.vocabulary.conditions;
  const status = dictionary.encounters.status;
  const armor = item.characterId ? pcArmor.get(item.characterId) : undefined;
  const marks = [
    ...(item.pc?.dead ? [t.dead] : item.pc?.dying ? [t.dying] : []),
    ...(item.away ? [outLabel(dictionary, state, item.pid)] : []),
    ...(item.gaveUp ? [t.gaveUp] : []),
    ...item.conditions.map((condition) => names[condition]),
    ...(item.concentrating ? [t.track.concentrating] : []),
    ...(item.dodging ? [t.track.dodging] : []),
  ];
  const saves = item.pc?.dying && !dying ? item.pc.deathSaves : null;
  const owed = item.concChecks[0];
  return (
    <>
      {named && !wide && <p className="text-xs font-bold text-fg">{item.name}</p>}
      <div className="realm-own-values" data-wide={wide || undefined}>
        {item.pc && (
          <HpStroke
            hp={item.pc.hp}
            hpMax={item.pc.hpMax}
            label={formatMessage(t.hpFor, { name: item.name })}
            text={`${formatMessage(dictionary.fightField.own.hp, { hp: item.pc.hp, hpMax: item.pc.hpMax })}${item.pc.temp > 0 ? ` ${formatMessage(t.hpTemp, { temp: item.pc.temp })}` : ''}`}
          />
        )}
        {armor !== undefined && (
          <p className="realm-own-values__armor">
            {wide ? (
              <>
                <b>{armor}</b> <span>{dictionary.fightField.own.armor}</span>
              </>
            ) : (
              formatMessage(t.acValue, { ac: armor })
            )}
          </p>
        )}
        <button type="button" className="realm-own-values__more" aria-haspopup="dialog" aria-label={[formatMessage(dictionary.fightField.own.more, { name: item.name }), ...marks].join(', ')} onClick={onOpen}>
          <span className="min-w-0">{marks.length > 0 ? new Intl.ListFormat(lang, { type: 'unit' }).format(marks) : dictionary.ui.details}</span>
          <Icon name="chevron-right" className="shrink-0" />
        </button>
      </div>
      {saves && <DeathSaves fight={fight} saves={saves} />}
      {(saves || owed !== undefined) && (
        <div className="flex flex-wrap gap-2">
          {owed !== undefined && (
            <Button variant="primary" size="sm" icon="dices" disabled={busy !== null} onClick={() => void concentrationSave(item, owed)}>
              {formatMessage(status.concentrationSave, { dc: owed })}
            </Button>
          )}
          {saves && (
            <Button variant="primary" size="sm" icon="dices" disabled={busy !== null} onClick={() => deathSave(item)}>
              {status.rollDeathSave}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
