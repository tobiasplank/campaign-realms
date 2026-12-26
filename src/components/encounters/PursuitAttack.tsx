/**
 * Attacking in a pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule): only what gets there from here can be chosen, a long shot
 * starts with Disadvantage, and Grapple and Shove stand beside the weapons.
 * Reach and distance come from chaseTurn.ts.
 */
import { useState, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import '../../i18n/parts/characters';
import '../../i18n/parts/chase';
import '../../i18n/parts/encounters';
import { actionEvents } from '../../lib/encounters/actions';
import { chaseAttacks, reachOn, rivals, wayOf, type ChaseAttack, type ChaseTurn, type Reached } from '../../lib/encounters/chaseTurn';
import type { OutgoingEvent } from '../../lib/encounters/client';
import { ATTACK_NAME_MAX, type AttackMode, type AttackOption, type GrabWay } from '../../lib/encounters/events';
import { grabEvent } from '../../lib/encounters/grabbing';
import { BESIDE_FEET } from '../../lib/encounters/pursuitTrack';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import type { Say } from '../../lib/ui/address';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import { clip } from '../../lib/validate';
import Button from '../base/Button';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import { ActionCard } from './ActionCards';
import { actionTexts, iconOf } from './actionTexts';
import CombatantAvatar from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

interface PursuitAttackProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  state: EncounterState;
  turn: ChaseTurn;
  options: readonly AttackOption[];
  /** DC of its Grapple and Shove; undefined where it isn't known */
  grab: number | undefined;
  portraits: ReadonlyMap<string, CharacterPicture>;
  isDm: boolean;
  busy: boolean;
  onSend: (events: OutgoingEvent[]) => Promise<boolean>;
  onBack: () => void;
  say: Say;
  /** Shows the button that acts: in the panel, and in the bar on phones */
  action: (props: { label: string; icon: 'swords' | 'handshake' | 'swap'; disabled: boolean; onClick: () => void }) => ReactNode;
}

type Shove = Exclude<GrabWay, 'hold'>;

/** Limited uses of a stat block's attack that are left */
const spentUse = (item: Combatant, name: string) => item.resources.some((resource) => resource.name === name && resource.spent >= resource.max);

export default function PursuitAttack({ dictionary, lang, state, turn, options, grab, portraits, isDm, busy, onSend, onBack, say, action }: PursuitAttackProps) {
  const t = dictionary.chase.attack;
  const g = dictionary.chase.grab;
  const play = dictionary.characters.play;
  const { item } = turn;
  const { summary } = actionTexts(dictionary);
  const feet = (value: number) => formatMeasure(value, 'foot', lang);
  const attacks = chaseAttacks(state, turn, options, (weapon) => clip(formatMessage(t.thrown, { weapon }), ATTACK_NAME_MAX));
  const beside = rivals(state, turn)
    .flatMap((pid) => {
      const reached = reachOn(state, item.pid, pid, { reach: BESIDE_FEET });
      return reached ? [{ pid, reached }] : [];
    })
    .sort((a, b) => a.reached.feet - b.reached.feet);
  const grabs = grab !== undefined && beside.some(({ reached }) => reached.missing === 0);
  const firstUsable = attacks.findIndex((attack) => attack.usable && !spentUse(item, attack.base));

  const [picked, setPicked] = useState<number | 'hold' | 'shove' | null>(null);
  const [aimed, setAimed] = useState<string | null>(null);
  const [wanted, setWanted] = useState<AttackMode | null>(null);
  const [way, setWay] = useState<Shove>('prone');

  const choice = picked ?? (firstUsable >= 0 ? firstUsable : grabs ? 'hold' : null);
  const attack: ChaseAttack | null = typeof choice === 'number' ? (attacks[choice] ?? null) : null;
  const targets = attack?.targets ?? (choice === null ? [] : beside);
  const target = targets.find((entry) => entry.pid === aimed && entry.reached.missing === 0) ?? targets.find((entry) => entry.reached.missing === 0) ?? null;
  const mode = wanted ?? (target && (target.reached.far || target.reached.close) ? 'disadvantage' : 'normal');
  const choose = (next: number | 'hold' | 'shove') => {
    setPicked(next);
    setWanted(null);
  };

  const distanceText = ({ option }: ChaseAttack): string | null => {
    if (option.range && option.ranged) return option.range[1] > option.range[0] ? formatMessage(t.range, { near: feet(option.range[0]), far: feet(option.range[1]) }) : formatMessage(t.rangePlain, { near: feet(option.range[0]) });
    if (option.reach !== undefined) return formatMessage(t.reach, { distance: feet(option.reach) });
    return null;
  };
  const noteOf = ({ missing, far, close }: Reached) => (missing > 0 ? formatMessage(t.missing, { distance: feet(missing) }) : far ? t.far : close ? t.close : t.inReach);

  const act = async () => {
    if (!target) return;
    if (!attack) {
      if (grab !== undefined && typeof choice === 'string') await onSend([{ scope: 'all', event: grabEvent(state, item.pid, target.pid, grab, choice === 'hold' ? 'hold' : way) }]);
      return;
    }
    const events = actionEvents(item.pid, attack.option, [target.pid], mode, undefined, undefined, undefined, true);
    const limited = isDm && !item.characterId ? item.resources.find((resource) => resource.name && resource.name === attack.base) : undefined;
    if (limited) events.push({ scope: 'gm', event: { t: 'use', pid: item.pid, key: limited.key, delta: 1 } });
    await onSend(events);
  };
  const walk = turn.ran ? 0 : wayOf(turn, null);

  /** Feet missing to the closest of them, in words; null when one is in reach */
  const shortOf = (entries: readonly { reached: Reached }[]): string | null => {
    if (entries.length === 0) return t.nobody;
    const missing = Math.min(...entries.map(({ reached }) => reached.missing));
    return missing > 0 ? formatMessage(t.tooFar, { distance: feet(missing) }) : null;
  };
  const attackCard = (entry: ChaseAttack, index: number) => {
    const reason = spentUse(item, entry.base) ? dictionary.encounters.attack.spentUse : shortOf(entry.targets);
    const detail = [summary(entry.option, false), distanceText(entry)].filter(Boolean).join(', ');
    return { off: reason !== null, card: <ActionCard key={index} icon={iconOf(entry.option)} label={entry.option.name} detail={reason === null ? detail : null} pressed={choice === index} disabled={reason !== null} reason={reason ?? undefined} onClick={() => choose(index)} /> };
  };
  const grabReason = shortOf(beside);
  const grabCards =
    grab === undefined
      ? []
      : [
          { off: !grabs, card: <ActionCard key="hold" icon="handshake" label={g.hold} detail={grabs ? formatMessage(g.holdDetail, { dc: grab }) : null} pressed={choice === 'hold'} disabled={!grabs} reason={grabReason ?? undefined} onClick={() => choose('hold')} /> },
          { off: !grabs, card: <ActionCard key="shove" icon="swap" label={g.shove} detail={grabs ? formatMessage(g.shoveDetail, { distance: feet(BESIDE_FEET), dc: grab }) : null} pressed={choice === 'shove'} disabled={!grabs} reason={grabReason ?? undefined} onClick={() => choose('shove')} /> },
        ];
  // What can be chosen stands first; the rest stays visible in grey, each with its reason, below target and button so nobody scrolls past it
  const all = [...attacks.map(attackCard), ...grabCards];
  const possible = all.filter(({ off }) => !off).map(({ card }) => card);
  const impossible = all.filter(({ off }) => off).map(({ card }) => card);
  const cards = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-2';

  return (
    <>
      <div className="space-y-2">
        <Button size="sm" variant="ghost" icon="arrow-left" onClick={onBack}>
          {t.back}
        </Button>
        <h4 className="font-serif text-xs text-fg-secondary">{turn.heldBy.length > 0 || turn.ran ? t.titleHeld : t.title}</h4>
        {attacks.length === 0 && grab === undefined ? (
          <p className="text-sm text-fg-secondary">{t.none}</p>
        ) : (
          <>
            {possible.length > 0 ? <div className={cards}>{possible}</div> : <p className="text-sm text-fg-secondary">{t.nobodyNear}</p>}
          </>
        )}
      </div>
      {targets.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-serif text-xs text-fg-secondary">{t.target}</h4>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-2" role="group" aria-label={t.target}>
            {targets.map(({ pid, reached }) => {
              const who = state.combatants.find((entry) => entry.pid === pid);
              const chosen = target?.pid === pid;
              return (
                who && (
                  <button key={pid} type="button" className="realm-chase-target" aria-pressed={chosen} disabled={reached.missing > 0} onClick={() => { setAimed(pid); setWanted(null); }}>
                    <span className="realm-chase-target__face">
                      <CombatantAvatar combatant={who} portraits={portraits} size="sm" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{who.name}</span>
                      <span className={`block text-2xs ${reached.missing > 0 ? 'text-warning' : 'text-fg-secondary'}`}>{`${formatMessage(t.away, { distance: feet(reached.feet) })} · ${noteOf(reached)}`}</span>
                    </span>
                    {chosen && <Icon name="check" className="text-accent" />}
                  </button>
                )
              );
            })}
          </div>
        </div>
      )}
      {attack && target && (
        <SegmentedControl
          label={dictionary.encounters.attack.mode}
          value={mode}
          options={[
            { value: 'normal' as const, label: play.normal },
            { value: 'advantage' as const, label: play.advantage },
            { value: 'disadvantage' as const, label: play.disadvantage },
          ]}
          onChange={setWanted}
        />
      )}
      {choice === 'shove' && (
        <SegmentedControl
          label={g.effect}
          value={way}
          options={[
            { value: 'push' as const, label: formatMessage(g.ways.push, { distance: feet(BESIDE_FEET) }) },
            { value: 'prone' as const, label: g.ways.prone },
          ]}
          onChange={setWay}
        />
      )}
      {typeof choice === 'string' && <p className="text-xs text-fg-muted">{g.sizeHint}</p>}
      {walk > 0 && turn.heldBy.length === 0 && (
        <p className="flex items-start gap-2 text-sm text-fg-secondary">
          <Icon name="info" className="mt-0.5 shrink-0 text-gold" />
          {say(t.afterwards, { name: item.pid }, { distance: feet(walk) })}
        </p>
      )}
      {action({
        label: choice === 'hold' ? g.hold : choice === 'shove' ? g.shove : isDm ? formatMessage(t.goFor, { name: item.name }) : t.go,
        icon: choice === 'hold' ? 'handshake' : choice === 'shove' ? 'swap' : 'swords',
        disabled: busy || !target || (attack !== null && spentUse(item, attack.base)),
        onClick: () => void act(),
      })}
      {impossible.length > 0 && (
        <section className="space-y-2 pt-2" aria-labelledby="pursuit-attack-off">
          <h4 id="pursuit-attack-off" className="font-serif text-xs text-fg-secondary">
            {t.notNow}
          </h4>
          <div className={cards}>{impossible}</div>
        </section>
      )}
    </>
  );
}
