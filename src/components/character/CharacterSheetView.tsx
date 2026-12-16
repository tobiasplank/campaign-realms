/**
 * Read-only preview of a sheet derived by the rules engine
 * (deriveCharacterSheet): wizard summaries, the premade gallery and NPC
 * previews. The playable sheet is `CharacterHeader`, `CoreStats` and
 * `CharacterSheetTabs`; this file also lends them `AbilityGrid`, `Rollable`
 * and the feature names.
 */
import SrdNotice from '../content/SrdNotice';
import type { ReactNode } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import { hasSpells } from '../../lib/rules/srd521/featureSpells';
import { ABILITIES, SKILLS, type Ability, type Skill } from '../../lib/srd/schema';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterSheet, DerivedFeature } from '../../lib/rules/srd521/types';
import { formatMessage } from '../../lib/ui/format';
import type { RollKind } from '../../lib/play/rollLog';
import type { Roller } from '../play/useRoller';
import type { RulesLabels } from './labels';
import SearchAlias from './sheet/SearchAlias';
import InfoDot from './sheet/InfoDot';
import { searchId, useSearchFilter } from './sheet/searchContext';
import { formatMeasure } from '../../lib/ui/units';

interface SheetProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** Makes values clickable to roll them (character page) */
  roller?: Roller;
}

/** A value that rolls a d20 with its modifier when a roller is given */
export function Rollable({
  roller,
  kind,
  label,
  modifier,
  rollLabel,
  className,
  children,
  ability,
  skill,
}: {
  roller?: Roller;
  kind: RollKind;
  label: string;
  modifier: number;
  rollLabel: string;
  /** Ability of a check or save, for conditions that affect some abilities */
  ability?: Ability;
  /** Skill of a skill check, for traits that give Advantage on it */
  skill?: Skill;
  className?: string;
  children: ReactNode;
}) {
  if (!roller) return <div className={className}>{children}</div>;
  return (
    <button
      type="button"
      className={`realm-rollable text-left ${className ?? ''}`}
      aria-label={formatMessage(rollLabel, { label })}
      onClick={() => roller.d20(kind, label, modifier, ability, skill)}
    >
      {children}
    </button>
  );
}

/** The picked option of a species trait */
function speciesOptionOf(feature: DerivedFeature, content: RulesContent) {
  if (!feature.option) return undefined;
  return content.get('species', feature.ref)?.data.options?.[feature.key]?.find((option) => option.key === feature.option);
}

export function featureName(feature: DerivedFeature, content: RulesContent, labels: RulesLabels): string {
  if (feature.source === 'class') {
    return labels.text(content.get('class', feature.ref)?.data.features.find((item) => item.key === feature.key)?.name) || feature.key;
  }
  if (feature.source === 'subclass') {
    return labels.text(content.get('subclass', feature.ref)?.data.features.find((item) => item.key === feature.key)?.name) || feature.key;
  }
  if (feature.source === 'species') {
    const name = labels.text(content.get('species', feature.ref)?.data.traits.find((item) => item.key === feature.key)?.name) || feature.key;
    const option = speciesOptionOf(feature, content);
    return option ? labels.traitOption(name, labels.text(option.name)) : name;
  }
  return labels.text(content.get('feat', feature.ref)?.data.benefits.find((item) => item.key === feature.key)?.name) || feature.key;
}

/** Rules text of a derived feature */
export function featureDescription(feature: DerivedFeature, content: RulesContent, labels: RulesLabels): string {
  if (feature.source === 'class') return labels.text(content.get('class', feature.ref)?.data.features.find((item) => item.key === feature.key)?.description);
  if (feature.source === 'subclass') return labels.text(content.get('subclass', feature.ref)?.data.features.find((item) => item.key === feature.key)?.description);
  if (feature.source === 'species') {
    const text = labels.text(content.get('species', feature.ref)?.data.traits.find((item) => item.key === feature.key)?.description);
    // The picked option's own text follows the trait's
    const option = labels.text(speciesOptionOf(feature, content)?.description);
    return option ? `${text}\n\n${option}` : text;
  }
  return labels.text(content.get('feat', feature.ref)?.data.benefits.find((item) => item.key === feature.key)?.description);
}

export function CombatStats({ sheet, labels, dictionary }: Omit<SheetProps, 'content' | 'roller'>) {
  const t = dictionary.characterWizard.preview;
  const stats: [string, string][] = [
    [t.hitPoints, String(sheet.hitPoints.max)],
    [t.armorClass, String(sheet.armorClass.value)],
    [t.proficiency, labels.modifier(sheet.proficiencyBonus)],
    [t.initiative, labels.modifier(sheet.initiative)],
    [t.speed, formatMeasure(sheet.speed, 'foot')],
    [t.passivePerception, String(sheet.passivePerception)],
  ];
  return (
    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {stats.map(([label, value]) => (
        <div key={label} className="rounded-lg border border-line-subtle bg-surface-sunken/60 px-3 py-2">
          <dt className="text-2xs text-fg-muted">{label}</dt>
          <dd className="font-mono font-semibold text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AbilityGrid({
  sheet,
  labels,
  roller,
  dictionary,
  onInfo,
}: {
  sheet: CharacterSheet;
  labels: RulesLabels;
  roller?: Roller;
  dictionary?: TranslationDictionary;
  /** Opens the details of an ability; adds a small "i" at the top right of each tile */
  onInfo?: (ability: Ability) => void;
}) {
  const play = dictionary?.characters.play;
  const visible = useSearchFilter();
  return (
    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
      {ABILITIES.filter((ability) => visible(searchId.check(ability))).map((ability) => {
        const value = sheet.abilities[ability];
        const content = (
          <>
            <span className="block text-2xs font-bold tracking-wider text-fg-muted">{labels.abilityShort(ability)}</span>
            <span className="block font-mono text-lg font-semibold text-fg">{labels.modifier(value.modifier)}</span>
            <span className="block text-2xs text-fg-faint">{value.score}</span>
            <SearchAlias id={searchId.check(ability)} />
          </>
        );
        const info = onInfo && dictionary && (
          <InfoDot label={formatMessage(dictionary.characters.info.details, { name: formatMessage(dictionary.characters.info.checkTitle, { ability: labels.ability(ability) }) })} onClick={() => onInfo(ability)} />
        );
        const host = (tile: ReactNode) =>
          info ? (
            <div key={ability} className="realm-info-host realm-info-host--corner">
              {info}
              {tile}
            </div>
          ) : (
            tile
          );
        if (roller && play) {
          return host(
            <Rollable
              key={ability}
              roller={roller}
              kind="check"
              ability={ability}
              label={formatMessage(play.checkLabel, { ability: labels.ability(ability) })}
              modifier={value.modifier}
              rollLabel={play.roll}
              className="realm-tile w-full px-2 py-2 text-center"
            >
              {content}
            </Rollable>,
          );
        }
        return host(
          <div key={ability} className="realm-tile px-2 py-2 text-left">
            {content}
          </div>,
        );
      })}
    </div>
  );
}

/** Spellcasting of the sheet: save DC, spell attack, slots and the spell lists (read-only preview) */
export function SpellcastingSection({
  sheet,
  labels,
  dictionary,
  heading,
}: {
  sheet: CharacterSheet;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  heading: string;
}) {
  const play = dictionary.characters.play;
  const t = dictionary.characters.view;
  const steps = dictionary.characterWizard.spellsStep;
  const casting = sheet.spellcastingClasses;
  // Spell slots are shared by all classes with Spellcasting; Pact Magic slots are separate.
  const shared = casting.find((info) => info.spellSlots.length > 0)?.spellSlots ?? [];
  const pact = casting.find((info) => info.pactSlots)?.pactSlots ?? null;
  const slots = [
    ...shared.map((count, index) => formatMessage(steps.slotLevel, { level: index + 1, count })),
    ...(pact ? [formatMessage(steps.pactSlots, pact)] : []),
  ].join(' · ');
  // Headings per block when there is more than one (several classes, feat or species spells)
  const multi = casting.length + sheet.spellGroups.length > 1;
  const visible = useSearchFilter();
  const spells = (refs: readonly string[]) => refs.filter((ref) => visible(searchId.spell(ref)));
  const plain = 'border-line-subtle text-fg-secondary';
  const gold = 'border-line-gold text-gold';

  const block = ({
    key,
    title,
    stats,
    lists,
    note,
  }: {
    key: string;
    title: string;
    /** Save DC and attack bonus; null when the ability is not chosen */
    stats: { saveDc: number; attackBonus: number; attackLabel: string; slots: boolean } | null;
    lists: [string, string[], string, string?][];
    note?: string;
  }) => {
    const showStats = visible(searchId.castingStats(key));
    const shown = lists.filter(([, refs]) => refs.length > 0);
    if (!showStats && shown.length === 0) return null;
    return (
      <div key={key} className={multi ? 'mb-4' : undefined}>
        {multi && <h4 className="text-xs font-semibold text-fg mb-2">{title}</h4>}
        {showStats && stats && (
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs mb-3">
            {[
              [steps.saveDc, String(stats.saveDc)],
              [steps.attack, labels.modifier(stats.attackBonus)],
              ...(stats.slots ? [[steps.slots, slots || '-']] : []),
            ].map(([term, value]) => (
              <div key={term} className="rounded-md border border-line-subtle bg-surface-sunken/60 px-2 py-1">
                <dt className="text-2xs text-fg-muted">{term}</dt>
                <dd className="text-fg font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {showStats && note && <p className="mb-3 text-xs text-fg-muted">{note}</p>}
        {shown.map(([title, refs, tone, hint]) => (
          <div key={title} className="mb-2">
            <h4 className="text-2xs font-semibold text-fg-muted mb-1">{title}</h4>
            {hint && <p className="text-2xs text-fg-faint mb-1">{hint}</p>}
            <ul className="flex flex-wrap gap-2 text-xs">
              {refs.map((ref) => (
                <li key={ref} className={`px-2 py-1 rounded-md border ${tone}`}>
                  {labels.entry('spell', ref)}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  };

  return (
    <section>
      <h3 className={heading}>{t.spellcastingHeading}</h3>
      {casting.length > 1 && (
        <p className="mb-3 text-xs">
          <span className="text-fg-muted">{steps.slots}: </span>
          <span className="text-fg font-semibold">{slots || '-'}</span>
        </p>
      )}
      {casting.map((spellcasting) => {
        const className = labels.entry('class', spellcasting.class);
        const classLevel = sheet.classes.find((cls) => cls.ref === spellcasting.class)?.level;
        return block({
          key: spellcasting.prefix,
          title: classLevel ? `${className} ${classLevel}` : className,
          stats: {
            saveDc: spellcasting.saveDc,
            attackBonus: spellcasting.attackBonus,
            attackLabel: multi ? `${play.spellAttack} (${className})` : play.spellAttack,
            slots: casting.length === 1,
          },
          // Characters from before the spellbook prepare from the whole list until it is filled
          note: spellcasting.spellbook?.length === 0 ? t.spellbookEmpty : undefined,
          lists: [
            [t.cantrips, spells([...spellcasting.knownCantrips, ...spellcasting.featureCantrips]), plain],
            [t.preparedSpells, spells(spellcasting.preparedList), plain],
            [t.alwaysPrepared, spells(spellcasting.alwaysPrepared), gold],
            [t.featureSpells, spells(spellcasting.featureSpells), gold, t.featureSpellsHint],
            [t.spellbook, spells((spellcasting.spellbook ?? []).filter((ref) => !spellcasting.preparedList.includes(ref))), plain, t.spellbookHint],
          ],
        });
      })}
      {sheet.spellGroups.map((group) => {
        const source = labels.entry(group.source, group.ref);
        const title = group.option ? formatMessage(t.groupSpecies, { species: source, option: labels.text(group.option) }) : source;
        return block({
          key: group.key,
          title,
          stats:
            group.saveDc !== null && group.attackBonus !== null
              ? { saveDc: group.saveDc, attackBonus: group.attackBonus, attackLabel: `${play.spellAttack} (${title})`, slots: false }
              : null,
          note: group.ability === null ? t.groupAbilityMissing : undefined,
          lists: [
            [t.cantrips, spells(group.cantrips), plain],
            [t.alwaysPrepared, spells(group.spells), gold],
          ],
        });
      })}
    </section>
  );
}

export default function CharacterSheetView({ sheet, content, labels, dictionary }: Omit<SheetProps, 'roller'>) {
  const t = dictionary.characters.view;
  const rules = dictionary.rules;
  const heading = 'font-serif font-bold text-heading mb-2';
  const proficiencies: [string, string[]][] = [
    [t.armor, sheet.proficiencies.armor.map((value) => rules.armorTraining[value as keyof typeof rules.armorTraining] ?? value)],
    [t.weapons, sheet.proficiencies.weaponCategories.map((value) => rules.weaponCategories[value as keyof typeof rules.weaponCategories] ?? value)],
    [t.tools, sheet.proficiencies.tools.map((ref) => labels.entry('item', ref))],
    [t.languages, sheet.proficiencies.languages.map((ref) => labels.entry('language', ref))],
  ];

  return (
    <div className="space-y-6">
      <CombatStats sheet={sheet} labels={labels} dictionary={dictionary} />
      {sheet.classes.length > 1 && (
        <p className="text-xs text-fg-secondary">
          {formatMessage(t.classesLine, {
            classes: sheet.classes
              .map((cls) => `${labels.entry('class', cls.ref)} ${cls.level}${cls.subclass ? ` (${labels.entry('subclass', cls.subclass)})` : ''}`)
              .join(' / '),
          })}
          {' · '}
          {formatMessage(t.hitDiceLine, { dice: sheet.hitPoints.dice.map((group) => formatMessage(dictionary.characterWizard.classStep.hitDiceCount, group)).join(', ') })}
        </p>
      )}

      <section>
        <h3 className={heading}>{t.abilitiesHeading}</h3>
        <AbilityGrid sheet={sheet} labels={labels} dictionary={dictionary} />
        <p className="mt-2 text-2xs text-fg-muted">
          {t.savingThrow}:{' '}
          {ABILITIES.map((ability) => {
            const value = sheet.abilities[ability];
            return `${labels.abilityShort(ability)} ${labels.modifier(value.save)}${value.saveProficient ? ' *' : ''}`;
          }).join(' · ')}
        </p>
      </section>

      <section>
        <h3 className={heading}>{t.skillsHeading}</h3>
        <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 text-xs">
          {SKILLS.map((skill) => {
            const value = sheet.skills[skill];
            const tone = value.proficient ? 'text-fg font-semibold' : 'text-fg-muted';
            const inner = (
              <>
                <span>
                  {labels.skill(skill)} <span className="text-fg-faint font-normal">({labels.abilityShort(value.ability)})</span>
                </span>
                <span className="font-mono">{labels.modifier(value.bonus)}</span>
              </>
            );
            return (
              <li key={skill} className={`flex justify-between gap-2 ${tone}`}>
                {inner}
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h3 className={heading}>{t.proficienciesHeading}</h3>
        <dl className="space-y-1 text-xs">
          {proficiencies
            .filter(([, values]) => values.length > 0)
            .map(([label, values]) => (
              <div key={label} className="flex flex-wrap gap-x-2">
                <dt className="text-fg-muted">{label}:</dt>
                <dd className="text-fg">{values.join(', ')}</dd>
              </div>
            ))}
        </dl>
      </section>

      <section>
        <h3 className={heading}>{t.featuresHeading}</h3>
        <ul className="flex flex-wrap gap-2 text-xs">
          {sheet.features.map((feature) => (
            <li key={`${feature.source}:${feature.ref}:${feature.key}`} className="px-2 py-1 rounded-md border border-line-subtle bg-surface-sunken/60 text-fg-secondary">
              {featureName(feature, content, labels)}
            </li>
          ))}
          {sheet.feats.map((ref) => (
            <li key={ref} className="px-2 py-1 rounded-md border border-line-gold text-gold">
              {labels.entry('feat', ref)}
            </li>
          ))}
        </ul>
      </section>

      {hasSpells(sheet) && <SpellcastingSection sheet={sheet} labels={labels} dictionary={dictionary} heading={heading} />}

      <section>
        <h3 className={heading}>{t.equipmentHeading}</h3>
        <ul className="space-y-0.5 text-xs text-fg-secondary">
          {sheet.equipment.items.map((item, index) => (
            <li key={`${item.item}:${index}`}>
              {item.quantity > 1 ? `${item.quantity} ` : ''}
              {labels.entry('item', item.item)}
            </li>
          ))}
          {sheet.equipment.coins > 0 && <li className="text-gold">{formatMessage(t.coins, { gp: sheet.equipment.coins / 100 })}</li>}
        </ul>
      </section>
      <SrdNotice dictionary={dictionary} />
    </div>
  );
}
