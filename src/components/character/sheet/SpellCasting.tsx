/**
 * Casting an opened spell (redesign, stage 6): "Cast with what?" lists every
 * way (at will, as a Ritual, a free cast, item charges, slots of each level)
 * with what a higher level changes and what is left; used up ways stay in the
 * list. One button casts and rolls: healing and damage at once, after a spell
 * attack the damage waits for its own button (critical after a natural 20).
 * Below it the mark as favorite, preparing and repairs with the spell.
 */
import { useId, useState, type ReactNode } from 'react';
import Button from '../../base/Button';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/spellbook';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { spellAt, timesDice, withModifier, type SpellAtLevel } from '../../../lib/rules/srd521/spellFacts';
import { castableNow, mainChoice, type CastChoice, type CastingStats, type SheetCast, type SpellbookEntry } from '../../../lib/play/spellbook';
import { localDice } from '../../../lib/play/dice';
import { castAnnouncement } from '../../../lib/campaign/rollAnnounce';
import { formatMessage } from '../../../lib/ui/format';
import { showRollToast } from '../../../lib/ui/toast';
import { useRollStream } from '../../play/RollStream';
import { useSheetFight } from '../../play/SheetFight';
import type { Roller } from '../../play/useRoller';
import type { RulesLabels } from '../labels';
import { areaText, effectText, extrasOf, factsOf } from './spellTexts';

interface SpellCastingProps {
  entry: SpellbookEntry;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  locale: string;
  characterLevel: number;
  stats: CastingStats;
  choices: CastChoice[] | null;
  /** A way to cast and, apart, what is left of it */
  optionText: (option: SheetCast) => { label: string; left: string | null };
  roller?: Roller;
  onCast?: (option: SheetCast) => boolean;
  /** Cast, and nothing is left to roll */
  onDone: () => void;
  favorite: boolean;
  onFavorite?: (favorite: boolean) => void;
  /** Put back (counted prepared spells) */
  onUnprepare?: () => void;
  /** Prepare (learned, not prepared) */
  onPrepare?: () => void;
  /** Why preparing is not possible now (every prepared spell chosen) */
  prepareBlocked?: string;
  /** Repairs with this spell (Mending) */
  repair?: ReactNode;
}

export default function SpellCasting({ entry, content, labels, dictionary, locale, characterLevel, stats, choices, optionText, roller, onCast, onDone, favorite, onFavorite, onUnprepare, onPrepare, prepareBlocked, repair }: SpellCastingProps) {
  const t = dictionary.spellbook;
  const play = dictionary.characters.play;
  const heading = useId();
  const facts = factsOf(content, entry.ref);
  const name = labels.entry('spell', entry.ref);
  const modifier = stats.modifier ?? 0;
  const [picked, setPicked] = useState<number | null>(null);
  // A spell attack waits for its damage: the level decides the dice, a natural 20 a critical
  const [hit, setHit] = useState<{ level: number; total: number | null; critical: boolean } | null>(null);
  // In a campaign every cast shows in the dice stream, also cantrips without dice
  const stream = useRollStream();
  // While the character fights, the fight's panel casts (S2)
  const fight = useSheetFight();

  const ways = entry.level > 0 ? (choices ?? []) : [];
  const chosen = (picked !== null && ways[picked]?.usable ? ways[picked] : null) ?? mainChoice(ways);
  /** What one roll covers: every ray has an attack of its own, darts hit together */
  const together = (at: SpellAtLevel) => at.damage.map((damage) => (facts.attack || !at.shots ? damage : { ...damage, dice: timesDice(damage.dice, at.shots) }));
  const diceAt = (level: number, critical = false): string | null => {
    const at = spellAt(facts, entry.level, level, characterLevel);
    const text = at.damage.length > 0 ? together(at).map((damage) => localDice(withModifier(damage, modifier), dictionary.characters.rolls)).join(' + ') : at.heal ? localDice(at.heal.dice, dictionary.characters.rolls) : null;
    return text && formatMessage(at.damage.length > 0 ? (critical ? t.card.rollCritical : t.card.rollDamage) : t.card.rollHealing, { dice: text });
  };
  const rollEffect = (level: number, critical = false) => {
    if (!roller) return;
    const at = spellAt(facts, entry.level, level, characterLevel);
    if (at.damage.length > 0) {
      for (const damage of together(at)) roller.formula('damage', formatMessage(critical ? t.card.criticalLabel : t.card.damageLabel, { spell: name }), withModifier(damage, modifier), { critical });
    } else if (at.heal) {
      roller.formula('dice', formatMessage(t.card.healingLabel, { spell: name }), at.heal.modifier ? `${at.heal.dice} + ${modifier}` : at.heal.dice);
    }
  };
  const rollAttack = (level: number) => {
    if (!roller) return;
    const result = roller.d20('spell-attack', formatMessage(t.card.attackLabel, { spell: name }), stats.attackBonus);
    setHit({ level, total: result?.total ?? null, critical: result?.natural === 'critical' });
  };
  /** After the cast stands in the stream: the attack, or what the spell does at once */
  const follow = (level: number) => {
    if (facts.attack && roller) return rollAttack(level);
    // A DM asking for rolls asks for them one by one
    if (roller?.asks && diceAt(level)) return setHit({ level, total: null, critical: false });
    if (diceAt(level)) rollEffect(level);
    onDone();
  };
  const cast = () => {
    if (entry.level === 0) {
      stream?.(castAnnouncement(name, 0));
      // A roll names the spell itself
      if (!facts.attack && !diceAt(0)) showRollToast(formatMessage(t.card.castDone, { spell: name }));
      return follow(0);
    }
    if (!chosen?.usable || !onCast?.(chosen.option)) return;
    stream?.(castAnnouncement(chosen.option.kind === 'ritual' ? formatMessage(t.card.ritualCast, { spell: name }) : name, chosen.option.level));
    follow(chosen.option.level);
  };

  // DM roles asking a player to roll don't cast cantrips for them
  const castable = entry.level === 0 ? !!roller && !roller.asks : choices !== null && !!onCast && (!entry.bookOnly || ways.length > 0);
  const level = chosen?.option.level ?? entry.level;
  const castLabel = facts.attack && roller ? formatMessage(t.card.castAttack, { bonus: labels.modifier(stats.attackBonus) }) : roller && !roller.asks && diceAt(level) ? t.card.castRoll : t.card.cast;
  const rest = (onFavorite || onUnprepare || onPrepare || repair) && (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
      {onFavorite && (
        <Button size="sm" icon="star" className="realm-fav" aria-pressed={favorite} aria-label={formatMessage(favorite ? t.unfavorite : t.favorite, { spell: name })} onClick={() => onFavorite(!favorite)}>
          {t.favoriteShort}
        </Button>
      )}
      {onUnprepare && (
        <Button size="sm" icon="book-open" aria-label={formatMessage(t.unprepareSpell, { spell: name })} onClick={onUnprepare}>
          {t.putBack}
        </Button>
      )}
      {onPrepare && (
        <Button size="sm" icon="book-open" disabled={!!prepareBlocked} aria-label={formatMessage(t.prepareSpell, { spell: name })} onClick={onPrepare}>
          {t.prepareOne}
        </Button>
      )}
      {repair}
    </div>
  );

  if (fight && ((castable && !entry.bookOnly) || entry.level === 0)) {
    return (
      <div className="space-y-3">
        <Button variant="primary" className="w-full" disabled={entry.level > 0 && !castableNow(ways)} title={play.inFightHint} onClick={() => fight.act({ kind: 'spell', ref: entry.ref })}>
          {play.inFight}
        </Button>
        {rest}
      </div>
    );
  }
  const askedCantrip = entry.level === 0 && roller?.asks;
  return (
    <div className="space-y-3">
      {castable && entry.level > 0 && ways.length === 0 && <p className="text-xs text-fg-muted">{formatMessage(play.castNoSlot, { spell: name })}</p>}
      {castable && ways.length > 0 && (
        <section>
          <h3 id={heading} className="mb-1.5 font-serif text-lg font-semibold text-heading">
            {t.castWithWhat}
          </h3>
          <div className="realm-surface realm-list-rule px-4" role="radiogroup" aria-labelledby={heading}>
            {ways.map((way, index) => {
              const { label, left } = optionText(way.option);
              const at = spellAt(facts, entry.level, way.option.level, characterLevel);
              // What a higher slot changes stands with it; the spell's own values stand above
              const more = way.option.level > entry.level ? [effectText(at, facts, dictionary, modifier), areaText(at.area, t, locale), ...extrasOf(at, t, locale)].filter(Boolean) : [];
              return (
                <label key={`${way.option.kind}-${way.option.level}-${index}`} className="realm-spell-way">
                  <input type="radio" name={heading} checked={way === chosen} disabled={!way.usable} onChange={() => setPicked(index)} />
                  <span className="min-w-0">
                    <span className="block font-serif text-base leading-tight font-semibold">{label}</span>
                    {(left || more.length > 0) && <span className="block text-2xs text-fg-secondary">{[left, ...more].filter(Boolean).join(' · ')}</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      )}
      {hit && diceAt(hit.level, hit.critical) && (
        <Button
          variant="primary"
          className="w-full"
          onClick={() => {
            rollEffect(hit.level, hit.critical);
            setHit(null);
            onDone();
          }}
        >
          {diceAt(hit.level, hit.critical)}
        </Button>
      )}
      {hit?.total != null && (
        <p className="text-center text-xs text-fg-secondary" role="status">
          {formatMessage(play.rolledAttack, { total: hit.total })}
        </p>
      )}
      {castable && ways.length + Number(entry.level === 0) > 0 && (
        <Button variant={hit ? 'secondary' : 'primary'} className="w-full" disabled={entry.level > 0 && !chosen?.usable} onClick={cast}>
          {castLabel}
        </Button>
      )}
      {askedCantrip && (
        <div className="flex flex-wrap gap-x-4">
          {facts.attack && (
            <Button size="sm" icon="dices" onClick={() => rollAttack(0)}>
              {formatMessage(t.card.rollAttack, { bonus: labels.modifier(stats.attackBonus) })}
            </Button>
          )}
          {!facts.attack && diceAt(0) && (
            <Button size="sm" icon="dices" onClick={() => rollEffect(0)}>
              {diceAt(0)}
            </Button>
          )}
        </div>
      )}
      {rest}
    </div>
  );
}
