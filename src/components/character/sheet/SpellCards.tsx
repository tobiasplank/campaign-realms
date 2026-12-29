/**
 * Spell cards of the spellbook tab: one card per spell with name, casting
 * time, range, hit or DC, effect and notes (area, concentration, ritual,
 * free casts, items). Spells of level 1 and higher are cast with a split
 * button: the main half takes the first way (at will, a free cast, the
 * lowest slot), the arrow lists every other way with what the higher level
 * changes. Spell attacks are rolled on casting; damage or healing follow.
 * The "i" opens the details with the spell's sources.
 */
import { useState, type ReactNode } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import SplitButton from '../../base/SplitButton';
import type { ActionMenuItem } from '../../base/ActionMenu';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { entryTextFacts } from '../../../lib/srd/spellFactsWire';
import { spellAt, spellFacts, withModifier, type SpellAtLevel, type SpellFacts } from '../../../lib/rules/srd521/spellFacts';
import type { CastChoice, CastingStats, SheetCast, SpellbookEntry } from '../../../lib/play/spellbook';
import type { FreeCast } from '../../../lib/rules/srd521/types';
import type { PlayResource } from '../../../lib/play/state';
import { formatMessage } from '../../../lib/ui/format';
import type { Roller } from '../../play/useRoller';
import { localDice } from '../../../lib/play/dice';
import type { RulesLabels } from '../labels';
import { InfoMarker } from './InfoDot';
import SearchAlias from './SearchAlias';
import { searchId } from './searchContext';
import { formatMeasure } from '../../../lib/ui/units';
import { castAnnouncement } from '../../../lib/campaign/rollStream';
import { showRollToast } from '../../../lib/ui/toast';
import { useRollStream } from '../../play/RollStream';
import { useSheetFight } from '../../play/SheetFight';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

type Labels = TranslationDictionary['characters']['spellbook'];

/** Facts of a spell from its stored facts, its English text or what the server read from it (cached per reference, which names the revision) */
const factsCache = new Map<string, SpellFacts>();
export function factsOf(content: RulesContent, ref: string): SpellFacts {
  const cached = factsCache.get(ref);
  if (cached) return cached;
  const spell = content.get('spell', ref);
  const description = spell?.description;
  const facts = spellFacts(description?.en ?? Object.values(description ?? {})[0], spell?.data.facts, entryTextFacts(spell));
  factsCache.set(ref, facts);
  return facts;
}

/** "20 ft." or "6 m" */
function distance(feet: number, locale: string): string {
  return formatMeasure(feet, 'foot', locale, 1);
}

export function areaText(area: SpellFacts['area'], t: Labels, locale: string): string | null {
  if (!area) return null;
  const size = distance(area.size, locale);
  if (area.shape === 'line' && area.width) return formatMessage(t.area.lineWide, { size, width: distance(area.width, locale) });
  return formatMessage(t.area[area.shape], { size });
}

/** Damage or healing in short form: "8d6 Fire", "2d8 + 3 HP" */
export function effectText(at: SpellAtLevel, facts: SpellFacts, dictionary: TranslationDictionary, healMod: number): string | null {
  const t = dictionary.characters.spellbook.card;
  const rolls = dictionary.characters.rolls;
  const types = dictionary.vocabulary.damageTypes;
  if (at.damage.length > 0) return at.damage.map((entry) => [localDice(withModifier(entry, healMod), rolls), entry.type ? types[entry.type] : null].filter(Boolean).join(' ')).join(' + ');
  if (at.heal) return at.heal.modifier ? formatMessage(t.healMod, { dice: localDice(at.heal.dice, rolls), mod: healMod }) : formatMessage(t.heal, { dice: localDice(at.heal.dice, rolls) });
  if (facts.conditions.length > 0) return facts.conditions.map((condition) => dictionary.vocabulary.conditions[condition]).join(', ');
  return null;
}

/** What a level adds besides damage and healing: more targets, a bigger area, Hit Points */
export function extrasOf(at: SpellAtLevel, t: Labels, locale: string): string[] {
  const extras: string[] = [];
  if (at.more && at.more.count > 0) extras.push(formatMessage(t.card.more[at.more.noun], { count: at.more.count }));
  if (at.bonus) extras.push(formatMessage(t.card.bonus[at.bonus.target], { amount: at.bonus.amount }));
  if (at.text) extras.push(t.card.higherText);
  void locale;
  return extras;
}

export interface SpellCardProps {
  entry: SpellbookEntry;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  locale: string;
  characterLevel: number;
  stats: CastingStats | null;
  /** Spellcasting ability modifier (healing) */
  abilityModifier: number;
  /** Every way to cast, used up ones greyed out (the caster chooses the level) */
  choices: CastChoice[] | null;
  free: { cast: FreeCast; left: number; max: number; recharge: PlayResource['recharge'] } | null;
  itemName: (ref: string) => string;
  optionLabel: (option: SheetCast) => string;
  roller?: Roller;
  onCast?: (option: SheetCast) => boolean;
  onDetails: () => void;
  /** Counts toward the prepared spells of this class (name): the card says so */
  preparedFor?: string;
  /** Put back (counted prepared spells) */
  onUnprepare?: () => void;
  /** Prepare (learned, not prepared) */
  onPrepare?: () => void;
  /** Why preparing is not possible now (every prepared spell chosen) */
  prepareBlocked?: string;
  /** Marked by the player as a favorite */
  favorite?: boolean;
  onFavorite?: (favorite: boolean) => void;
  /** More actions beside the cast buttons (Mending: Repair) */
  extraActions?: ReactNode;
}

export function SpellCard({ entry, content, labels, dictionary, locale, characterLevel, stats, abilityModifier, choices, free, itemName, optionLabel, roller, onCast, onDetails, preparedFor, onUnprepare, onPrepare, prepareBlocked, favorite = false, onFavorite, extraActions }: SpellCardProps) {
  const t = dictionary.characters.spellbook;
  const play = dictionary.characters.play;
  const rolls = dictionary.characters.rolls;
  const spell = content.get('spell', entry.ref);
  const facts = factsOf(content, entry.ref);
  // The last cast: its level decides the dice; a spell attack rolled on casting decides a critical
  const [cast, setCast] = useState<{ level: number; attack?: { total: number; critical: boolean } } | null>(null);
  // In a campaign every cast shows in the dice stream, also cantrips without dice
  const stream = useRollStream();
  // While the character fights, the fight's panel casts (S2)
  const fight = useSheetFight();
  if (!spell) return null;
  const data = spell.data;
  const name = labels.entry('spell', entry.ref);
  const base = spellAt(facts, entry.level, entry.level, characterLevel);
  const shown = cast ? spellAt(facts, entry.level, cast.level, characterLevel) : base;
  const effect = effectText(shown, facts, dictionary, abilityModifier);
  const hit = facts.attack && stats ? labels.modifier(stats.attackBonus) : facts.save && stats ? formatMessage(t.card.save, { ability: labels.abilityShort(facts.save), dc: stats.saveDc }) : null;

  const notes = [
    areaText(shown.area, t, locale),
    ...extrasOf(shown, t, locale).filter((text) => text !== t.card.higherText),
    data.concentration ? t.card.concentration : null,
    data.ritual ? t.card.ritual : null,
    free ? formatMessage(t.card.free, { left: free.left, max: free.max, rest: t.card.rests[free.recharge] }) : null,
    ...entry.sources.flatMap((source) =>
      source.item ? [source.item.atWill ? formatMessage(t.card.atWill, { item: itemName(source.ref) }) : source.item.charges > 0 ? formatMessage(t.card.charges, { item: itemName(source.ref), cost: source.item.charges }) : itemName(source.ref)] : [],
    ),
  ].filter((value): value is string => !!value);

  const rollAttack = (level: number) => {
    if (!roller || !stats) return;
    const result = roller.d20('spell-attack', formatMessage(t.card.attackLabel, { spell: name }), stats.attackBonus);
    setCast({ level, ...(result ? { attack: { total: result.total, critical: result.natural === 'critical' } } : {}) });
  };
  const doCast = (option: SheetCast) => {
    if (!onCast?.(option)) return;
    stream?.(castAnnouncement(option.kind === 'ritual' ? formatMessage(t.card.ritualCast, { spell: name }) : name, option.level));
    if (facts.attack) rollAttack(option.level);
    else setCast({ level: option.level });
  };
  const castCantrip = () => {
    stream?.(castAnnouncement(name, 0));
    showRollToast(formatMessage(t.card.castDone, { spell: name }));
    if (facts.attack) rollAttack(0);
    else setCast({ level: 0 });
  };
  const rollEffect = () => {
    if (!roller) return;
    const at = cast ? spellAt(facts, entry.level, cast.level, characterLevel) : base;
    const critical = cast?.attack?.critical ?? false;
    if (at.damage.length > 0) {
      for (const damage of at.damage) roller.formula('damage', formatMessage(critical ? t.card.criticalLabel : t.card.damageLabel, { spell: name }), withModifier(damage, abilityModifier), { critical });
    } else if (at.heal) {
      roller.formula('dice', formatMessage(t.card.healingLabel, { spell: name }), at.heal.modifier ? `${at.heal.dice} + ${abilityModifier}` : at.heal.dice);
    }
    setCast(null);
  };

  const dice = shown.damage.length > 0 ? shown.damage.map((damage) => localDice(withModifier(damage, abilityModifier), rolls)).join(' + ') : shown.heal ? localDice(shown.heal.dice, rolls) : null;
  const critical = cast?.attack?.critical ?? false;
  const castable = entry.level > 0 && choices !== null && (!entry.bookOnly || choices.length > 0);
  // A Ritual takes too long for a fight: there only the other ways count
  const fightCast = choices?.find(({ option }) => option.kind !== 'ritual') ?? null;
  // DM roles asking a player to roll don't cast for them
  const cantripCast = entry.level === 0 && !!roller && !roller.asks;
  const cantripRoll = entry.level === 0 && !!roller;
  // Damage or healing follow a cast, cantrips included, so the dice stream shows the cast first; a DM asking for a save cantrip's damage asks for it alone

  // Arrow menu: every way to cast with what its level changes
  const menu: ActionMenuItem[] = (choices ?? []).map(({ option, usable }, index) => {
    const at = spellAt(facts, entry.level, option.level, characterLevel);
    const changes = [effectText(at, facts, dictionary, abilityModifier), areaText(at.area, t, locale), ...extrasOf(at, t, locale)].filter((value): value is string => !!value);
    return { id: `${option.kind}-${option.level}-${index}`, label: optionLabel(option), hint: changes.join(' · ') || undefined, icon: 'wand', disabled: !usable, onSelect: () => doCast(option) };
  });
  // The main half is the first way: at will, as a Ritual, for free or with the lowest slot; used up, it stays greyed out and the arrow offers the others
  const main = choices?.[0] ?? null;

  return (
    <li
      className="realm-spell-card realm-cover"
      data-always={entry.always || undefined}
      data-book={entry.bookOnly || undefined}
      data-counted={preparedFor ? true : undefined}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {/* The whole card opens the details; controls inside stay usable (.realm-cover__keep) */}
          <div className="flex items-center gap-1">
            <button type="button" className="realm-cover__open text-sm text-fg" aria-haspopup="dialog" aria-label={formatMessage(dictionary.characters.info.details, { name })} onClick={onDetails}>
              <span className="font-semibold">{name}</span>
            </button>
            {/* Favorite star right beside the name, filled while marked */}
            {onFavorite && (
              <button
                type="button"
                className="realm-fav realm-cover__keep"
                aria-pressed={favorite}
                aria-label={formatMessage(favorite ? t.unfavorite : t.favorite, { spell: name })}
                title={formatMessage(favorite ? t.unfavorite : t.favorite, { spell: name })}
                onClick={() => onFavorite(!favorite)}
              >
                <Icon name="star" />
              </button>
            )}
          </div>
          <SearchAlias id={searchId.spell(entry.ref)} />
          {entry.always ? (
            <p className="flex items-center gap-1 text-2xs font-semibold text-gold">
              <Icon name="sparkle" />
              {t.card.alwaysPrepared}
            </p>
          ) : preparedFor ? (
            <p className="flex items-center gap-1 text-2xs font-semibold text-accent">
              <Icon name="book-open" />
              {formatMessage(t.card.preparedFor, { class: preparedFor })}
            </p>
          ) : entry.bookOnly ? (
            <p className="text-2xs font-semibold text-fg-muted">{t.card.notPrepared}</p>
          ) : null}
        </div>
        <div className="realm-cover__keep flex items-start gap-2">
          {onUnprepare && (
            <Button variant="secondary" size="sm" icon="minus" aria-label={formatMessage(t.unprepareSpell, { spell: name })} onClick={onUnprepare}>
              {t.putBack}
            </Button>
          )}
          {onPrepare && (
            <Button variant="secondary" size="sm" icon="plus" disabled={!!prepareBlocked} title={prepareBlocked} aria-label={formatMessage(t.prepareSpell, { spell: name })} onClick={onPrepare}>
              {t.prepareOne}
            </Button>
          )}
        </div>
        <InfoMarker className="realm-info-dot--slide -mr-1 -mt-0.5" />
      </div>
      <dl className="realm-spell-card__facts">
        <div>
          <dt>{t.card.castingTime}</dt>
          <dd title={labels.text(data.castingTime)}>{labels.text(data.castingTime).split(',')[0]}</dd>
        </div>
        <div>
          <dt>{t.card.range}</dt>
          <dd>{labels.text(data.range)}</dd>
        </div>
        <div>
          <dt>{t.card.hit}</dt>
          <dd>{hit ?? '-'}</dd>
        </div>
        <div>
          <dt>{t.card.effect}</dt>
          <dd>{effect ?? '-'}</dd>
        </div>
      </dl>
      {notes.length > 0 && <p className="text-2xs text-fg-muted">{notes.join(' · ')}</p>}
      {fight && ((castable && !entry.bookOnly) || entry.level === 0) ? (
        <div className="realm-cover__keep flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon="wand" disabled={castable && !fightCast?.usable} title={play.inFightHint} onClick={() => fight.act({ kind: 'spell', ref: entry.ref })}>
            {play.inFight}
          </Button>
          {extraActions}
        </div>
      ) : (castable || cantripRoll || extraActions) && (
        <div className="realm-cover__keep flex flex-wrap items-center gap-2">
          {castable &&
            (main ? (
              choices.length > 1 ? (
                <SplitButton variant="secondary" icon="wand" onClick={() => doCast(main.option)} mainDisabled={!main.usable} menuLabel={formatMessage(t.card.castMenu, { spell: name })} items={menu}>
                  {formatMessage(t.card.castWith, { option: optionLabel(main.option) })}
                </SplitButton>
              ) : (
                <Button size="sm" variant="secondary" icon="wand" disabled={!main.usable} onClick={() => doCast(main.option)}>
                  {formatMessage(t.card.castWith, { option: optionLabel(main.option) })}
                </Button>
              )
            ) : (
              <span className="text-2xs text-fg-muted">{t.card.noCast}</span>
            ))}
          {cantripCast && (
            <Button size="sm" variant="secondary" icon="wand" onClick={castCantrip}>
              {facts.attack && stats ? formatMessage(t.card.castAttack, { bonus: labels.modifier(stats.attackBonus) }) : t.card.cast}
            </Button>
          )}
          {cantripRoll && !cantripCast && facts.attack && stats && (
            <Button size="sm" variant="secondary" icon="dices" onClick={() => rollAttack(0)}>
              {formatMessage(t.card.rollAttack, { bonus: labels.modifier(stats.attackBonus) })}
            </Button>
          )}
          {extraActions}
          {roller && dice && (cast !== null || (entry.level === 0 && !cantripCast && !facts.attack)) && (
            <Button size="sm" variant={critical ? 'primary' : 'secondary'} icon={shown.heal && shown.damage.length === 0 ? 'heart' : 'swords'} onClick={rollEffect}>
              {formatMessage(shown.damage.length > 0 ? (critical ? t.card.rollCritical : t.card.rollDamage) : t.card.rollHealing, { dice })}
            </Button>
          )}
          {cast?.attack && <span className="text-2xs text-fg-muted">{formatMessage(play.rolledAttack, { total: cast.attack.total })}</span>}
        </div>
      )}
    </li>
  );
}

/** Where a spell comes from, for its details */
export function SpellSources({ entry, stats, labels, dictionary, itemName }: { entry: SpellbookEntry; stats: readonly CastingStats[]; labels: RulesLabels; dictionary: TranslationDictionary; itemName: (ref: string) => string }) {
  const t = dictionary.characters.spellbook.sources;
  return (
    <section className="space-y-2">
      <h4 className="text-2xs font-semibold text-fg-muted">{t.heading}</h4>
      <ul className="space-y-1 text-xs">
        {entry.sources.map((source, index) => {
          const name = source.kind === 'item' ? itemName(source.ref) : labels.entry(source.kind === 'class' ? 'class' : source.kind, source.ref);
          const own = stats.find((entry) => entry.key === source.key);
          const extra = source.item ? (source.item.atWill ? t.itemAtWill : source.item.charges > 0 ? formatMessage(t.itemCharges, { cost: source.item.charges }) : null) : null;
          return (
            <li key={`${source.key}-${source.origin}-${index}`} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold text-fg">{name}</span>
              <span className="text-fg-muted">
                {[t.kinds[source.kind], t.origins[source.origin], extra].filter(Boolean).join(' · ')}
              </span>
              {own && <span className="text-fg-faint">{formatMessage(t.stats, { dc: own.saveDc, attack: labels.modifier(own.attackBonus) })}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What each higher slot the character has changes, for the details */
export function HigherLevels({ entry, content, dictionary, locale, characterLevel, levels, abilityModifier }: { entry: SpellbookEntry; content: RulesContent; dictionary: TranslationDictionary; locale: string; characterLevel: number; levels: readonly number[]; abilityModifier: number }) {
  const t = dictionary.characters.spellbook;
  const facts = factsOf(content, entry.ref);
  if (entry.level === 0 || !facts.upcast || facts.upcast.kind === 'text') return null;
  const rows = levels.filter((level) => level > entry.level).map((level) => {
    const at = spellAt(facts, entry.level, level, characterLevel);
    return [level, [effectText(at, facts, dictionary, abilityModifier), areaText(at.area, t, locale), ...extrasOf(at, t, locale)].filter(Boolean).join(' · ')] as const;
  });
  if (rows.length === 0) return null;
  return (
    <section className="space-y-2">
      <h4 className="text-2xs font-semibold text-fg-muted">{t.higherLevels}</h4>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {rows.map(([level, text]) => (
          <div key={level} className="contents">
            <dt className="text-fg-muted">{formatMessage(dictionary.rules.spellLevel, { level })}</dt>
            <dd className="font-semibold text-fg">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
