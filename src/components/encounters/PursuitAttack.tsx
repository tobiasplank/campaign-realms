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
import '../../i18n/parts/vocabulary';
import { actionEvents } from '../../lib/encounters/actions';
import { aimOf, chaseAttacks, chaseGrabs, chosenOf, firstAim, inReach, wayOf, type ChaseAttack, type ChaseTarget, type ChaseTurn } from '../../lib/encounters/chaseTurn';
import type { OutgoingEvent } from '../../lib/encounters/client';
import { ATTACK_NAME_MAX, type AttackMode, type AttackOption, type GrabWay } from '../../lib/encounters/events';
import { grabEvent } from '../../lib/encounters/grabbing';
import { BESIDE_FEET } from '../../lib/encounters/pursuitTrack';
import type { EncounterState } from '../../lib/encounters/state';
import type { Say } from '../../lib/ui/address';
import { chooseByArrow } from '../../lib/ui/choice-group';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure, unbroken } from '../../lib/ui/units';
import { clip } from '../../lib/validate';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import { ActionCard } from './ActionCards';
import { ACTION_LIST } from './actionPanel';
import { actionTexts, iconOf } from './actionTexts';
import CombatantAvatar from './CombatantAvatar';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import type { CharacterPicture } from './useCharacterPortraits';
import { useSneakAttack } from './useSneakAttack';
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
  /** The acting character's sheet, for Sneak Attack */
  sheet: DerivedSheet | undefined;
  onSend: (events: OutgoingEvent[]) => Promise<boolean>;
  onBack: () => void;
  say: Say;
  /** Shows the button that acts */
  action: (props: { label: string; icon: 'swords' | 'handshake' | 'swap'; disabled: boolean; onClick: () => void }) => ReactNode;
}

type Shove = Exclude<GrabWay, 'hold'>;
type Strike = Pick<ChaseAttack, 'key' | 'targets' | 'usable'>;

const GRABS = ['hold', 'shove'] as const;

export default function PursuitAttack({ dictionary, lang, state, turn, options, grab, portraits, isDm, busy, sheet, onSend, onBack, say, action }: PursuitAttackProps) {
  const t = dictionary.chase.attack;
  const g = dictionary.chase.grab;
  const play = dictionary.characters.play;
  const { item } = turn;
  const { summary } = actionTexts(dictionary);
  const feet = (value: number) => unbroken(formatMeasure(value, 'foot', lang));
  const attacks = chaseAttacks(state, turn, options, (weapon) => clip(formatMessage(t.thrown, { weapon }), ATTACK_NAME_MAX));
  const grabs = grab === undefined ? null : chaseGrabs(state, turn);
  const strikes: Strike[] = [...attacks, ...(grabs ? GRABS.map((key) => ({ key, targets: grabs.targets, usable: grabs.usable })) : [])];

  // The choice belongs to the attack and the target themselves: others move while someone chooses, and nothing may take their place unasked
  const [picked, setPicked] = useState<string | null>(() => strikes.find((strike) => strike.usable)?.key ?? null);
  const [aimed, setAimed] = useState<string | null>(() => firstAim(strikes.find((strike) => strike.usable)?.targets ?? []));
  const [wanted, setWanted] = useState<AttackMode | null>(null);
  const [way, setWay] = useState<Shove>('prone');

  const strike = chosenOf(strikes, picked);
  const choice = strike?.key ?? null;
  const attack: ChaseAttack | null = attacks.find((entry) => entry.key === choice) ?? null;
  const targets = strike?.targets ?? [];
  const target = aimOf(targets, aimed);
  const mode = wanted ?? (target && (target.reached.far || target.reached.close) ? 'disadvantage' : 'normal');
  const sneak = useSneakAttack({ dictionary, lang, state, actor: item, sheet, weapon: attack?.base ?? null, targets: target ? [target.pid] : [], mode });
  const choose = (next: string) => {
    setPicked(next);
    setAimed(firstAim(strikes.find((entry) => entry.key === next)?.targets ?? [], aimed));
    setWanted(null);
  };

  const distanceText = ({ option }: ChaseAttack): string | null => {
    if (option.range && option.ranged) return option.range[1] > option.range[0] ? formatMessage(t.range, { near: feet(option.range[0]), far: feet(option.range[1]) }) : formatMessage(t.rangePlain, { near: feet(option.range[0]) });
    if (option.reach !== undefined) return formatMessage(t.reach, { distance: feet(option.reach) });
    return null;
  };
  const noteOf = ({ reached: { missing, far, close }, waits }: ChaseTarget) => (waits ? t.waits : missing > 0 ? formatMessage(t.missing, { distance: feet(missing) }) : far ? t.far : close ? t.close : t.inReach);

  const act = async () => {
    if (!target) return;
    if (!attack) {
      if (grab !== undefined && choice !== null) await onSend([{ scope: 'all', event: grabEvent(state, item.pid, target.pid, grab, choice === 'hold' ? 'hold' : way) }]);
      return;
    }
    const events = actionEvents(item.pid, sneak.add(attack.option), [target.pid], mode, undefined, undefined, undefined, true);
    const limited = isDm && !item.characterId ? item.resources.find((resource) => resource.name && resource.name === attack.base) : undefined;
    if (limited) events.push({ scope: 'gm', event: { t: 'use', pid: item.pid, key: limited.key, delta: 1 } });
    await onSend(events);
  };
  const walk = turn.ran ? 0 : wayOf(turn, null);

  /** Why nobody can be attacked; null when somebody can */
  const shortOf = (entries: readonly ChaseTarget[]): string | null => {
    if (entries.length === 0) return t.nobody;
    if (entries.some(inReach)) return null;
    const missing = Math.min(...entries.map(({ reached }) => reached.missing));
    return missing > 0 ? formatMessage(t.tooFar, { distance: feet(missing) }) : t.waits;
  };
  const grabReason = !grabs || grabs.usable ? null : grabs.barred === null ? shortOf(grabs.targets) : grabs.barred === 'other' ? t.barred : dictionary.vocabulary.conditions[grabs.barred];
  // What can be chosen stands first; the rest stays visible in grey, each with its reason, below target and button so nobody scrolls past it
  const all: { key: string; icon: IconName; label: string; detail: string; reason: string | null }[] = [
    ...attacks.map((entry) => ({ key: entry.key, icon: iconOf(entry.option), label: entry.option.name, detail: [summary(entry.option, false), distanceText(entry)].filter(Boolean).join(', '), reason: entry.spent ? dictionary.encounters.attack.spentUse : shortOf(entry.targets) })),
    ...(grab === undefined
      ? []
      : [
          { key: 'hold', icon: 'handshake' as const, label: g.hold, detail: formatMessage(g.holdDetail, { dc: grab }), reason: grabReason },
          { key: 'shove', icon: 'swap' as const, label: g.shove, detail: formatMessage(g.shoveDetail, { distance: feet(BESIDE_FEET), dc: grab }), reason: grabReason },
        ]),
  ];
  const possible = all.filter(({ reason }) => reason === null);
  const impossible = all.filter(({ reason }) => reason !== null);
  const cardOf = ({ key, icon, label, detail, reason }: (typeof all)[number]) => (
    <ActionCard key={key} radio icon={icon} label={label} detail={reason === null ? detail : null} pressed={choice === key} disabled={reason !== null} reason={reason ?? undefined} onClick={() => choose(key)} />
  );

  return (
    <>
      {/* Tab passes the grey cards, so the group says what can't be done and why */}
      <div className="space-y-2" role="group" aria-labelledby="pursuit-attack-title" aria-describedby={impossible.length > 0 ? 'pursuit-attack-off-list' : undefined}>
        {impossible.length > 0 && (
          <span id="pursuit-attack-off-list" hidden>
            {formatMessage(t.offList, { list: new Intl.ListFormat(lang, { type: 'conjunction' }).format(impossible.map(({ label, reason }) => formatMessage(t.offItem, { attack: label, reason: reason ?? '' }))) })}
          </span>
        )}
        <Button icon="arrow-left" onClick={onBack}>
          {t.back}
        </Button>
        <h4 id="pursuit-attack-title" className="realm-fight-heading">{turn.heldBy.length > 0 || turn.ran ? t.titleHeld : t.title}</h4>
        {attacks.length === 0 && grab === undefined ? (
          <p className="text-sm text-fg-secondary">{t.none}</p>
        ) : (
          <>
            {possible.length > 0 ? <div className={ACTION_LIST} role="radiogroup" aria-labelledby="pursuit-attack-title">{possible.map(cardOf)}</div> : <p className="text-sm text-fg-secondary">{t.noneNow}</p>}
            {picked !== null && !strike && possible.length > 0 && <Alert tone="warning">{t.pickAgain}</Alert>}
          </>
        )}
      </div>
      {targets.length > 0 && (
        <div className="space-y-2">
          <h4 className="realm-fight-heading">{t.target}</h4>
          <div className={ACTION_LIST} role="radiogroup" aria-label={t.target}>
            {targets.map((entry) => {
              const { pid, reached } = entry;
              const free = inReach(entry);
              const who = state.combatants.find((item) => item.pid === pid);
              const chosen = target?.pid === pid;
              return (
                who && (
                  <div key={pid}>
                  <button type="button" className="realm-picture-rows__link realm-fight-target" role="radio" aria-checked={chosen} disabled={!free} onKeyDown={chooseByArrow} onClick={() => { setAimed(pid); setWanted(null); }}>
                    <CombatantAvatar combatant={who} portraits={portraits} size="sm" className="realm-fight-portrait" />
                    <span className="min-w-0 flex-1">
                      <span className="realm-picture-rows__name">{who.name}</span>
                      <span className={`realm-picture-rows__detail ${free ? '' : 'text-warning'}`}>{`${formatMessage(t.away, { distance: feet(reached.feet) })}, ${noteOf(entry)}`}</span>
                    </span>
                    <span className="realm-fight-mark" aria-hidden="true" />
                  </button>
                  </div>
                )
              );
            })}
          </div>
          {!target && <Alert tone="warning">{t.aimAgain}</Alert>}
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
      {attack && target && sneak.box}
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
      {(choice === 'hold' || choice === 'shove') && <p className="text-xs text-fg-muted">{g.sizeHint}</p>}
      {walk > 0 && turn.heldBy.length === 0 && (
        <p className="flex items-start gap-2 text-sm text-fg-secondary">
          <Icon name="info" className="mt-0.5 shrink-0 text-gold" />
          {say(t.afterwards, { name: item.pid }, { distance: feet(walk) })}
        </p>
      )}
      {action({
        label: choice === 'hold' ? g.hold : choice === 'shove' ? g.shove : isDm ? formatMessage(t.goFor, { name: item.name }) : t.go,
        icon: choice === 'hold' ? 'handshake' : choice === 'shove' ? 'swap' : 'swords',
        disabled: busy || !target,
        onClick: () => void act(),
      })}
      {impossible.length > 0 && (
        <section className="space-y-2 pt-2" aria-labelledby="pursuit-attack-off">
          <h4 id="pursuit-attack-off" className="realm-fight-heading">
            {t.notNow}
          </h4>
          <div className={ACTION_LIST} role="radiogroup" aria-labelledby="pursuit-attack-off">{impossible.map(cardOf)}</div>
        </section>
      )}
    </>
  );
}
