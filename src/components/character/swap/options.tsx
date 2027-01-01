/**
 * What a pick looks like where it is swapped (SwapParts.tsx): its picture, its
 * name and one short line, the same in the level up, after a rest and in
 * "Prepare spells"; and what its info button opens.
 */
import { useMemo, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/swaps';
import '../../../i18n/parts/terms';
import '../../../i18n/parts/vocabulary';
import { withoutMarks } from '../../../lib/campaignContent/shownText';
import type { ResolvedBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { deriveCharacterSheet } from '../../../lib/rules/srd521/derive';
import { alwaysReady, spellSlotsOf, type SpellSlots } from '../../../lib/rules/srd521/swapping';
import type { ChoiceSlot, ContentEntry } from '../../../lib/rules/srd521/types';
import type { LocalizedText, SpellSchool } from '../../../lib/srd/content';
import { teaser } from '../../../lib/srd/teaser';
import { plainTerm, termText } from '../../../lib/terms/terms';
import { compareLabels } from '../../../lib/ui/collate';
import DetailDrawer from '../../base/DetailDrawer';
import { later } from '../../base/Later';
import RulesText from '../../base/RulesText';
import SrdNotice from '../../content/SrdNotice';
import { weaponFacts } from '../../content/valueFacts';
import type { RulesLabels } from '../labels';
import SpellPicture, { spellLevelLabel, spellSubtitle } from '../SpellPicture';
import { SCHOOL_ICONS } from '../schoolIcons';
import { ChoiceFacts } from '../wizard/choice';
import { classOption } from '../wizard/ChoiceSlots';
import { optionPictures, pictureKindOf, thingPicture, useOptionPictures } from '../wizard/optionPictures';

/** Reads what the spell does from its text, which only an opened drawer needs */
const SpellDetails = later(() => import('../wizard/SpellDetails'), { spinner: true });

export interface SwapContext {
  resolved: ResolvedBuild;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

export interface SwapOption {
  value: string;
  name: string;
  /** Level of a spell, 0 for everything else */
  level: number;
  /** Of a spell */
  school?: SpellSchool;
  /** Below the name: the level of a spell and the one thing that matters most, or the start of the rules */
  line?: string;
  /** The line without the level, where the spell stands under its level anyway */
  fact?: string;
  origin?: string;
  picture?: ReactNode;
  /** Further words the search finds it by: "Ritual", "Concentration" */
  words: string;
  /** There is something to read about it */
  info: boolean;
}

export const isSpellSlot = ({ kind }: Pick<ChoiceSlot, 'kind'>): boolean => kind === 'cantrip' || kind === 'spell';

/** The one thing about a spell that matters most when preparing: a ritual, concentration, no plain action, else how far it reaches */
function spellFact({ data }: ContentEntry<'spell'>, { labels, dictionary }: SwapContext): string {
  const t = dictionary.characterWizard.spellPicker;
  const time = withoutMarks(labels.text(data.castingTime)).split(',')[0];
  if (data.level === 0) return [time, labels.text(data.range)].join(', ');
  if (data.ritual) return t.ritual;
  if (data.concentration) return t.concentration;
  return /^(action|aktion)$/i.test(time.trim()) ? labels.text(data.range) : time;
}

function descriptionOf(slot: ChoiceSlot, value: string, { resolved, content }: SwapContext): LocalizedText | undefined {
  if (slot.kind === 'feat') return content.get('feat', value)?.description;
  if (slot.kind === 'class-option') return classOption(resolved, slot, value)?.description;
  return undefined;
}

const weaponOf = (slot: ChoiceSlot, value: string, { content }: SwapContext) => (slot.kind === 'weapon-mastery' ? content.get('item', value) : null);

/** Reads the picks and options of a slot as they are shown */
export function useSwapOptions(context: SwapContext): (slot: ChoiceSlot, values: readonly string[]) => SwapOption[] {
  const pictured = useOptionPictures();
  const { content, labels, dictionary, resolved } = context;
  const { spellPicker } = dictionary.characterWizard;
  return (slot, values) => {
    const picture = optionPictures(pictured, content, pictureKindOf(slot), slot.options ?? []);
    return values.map((value) => {
      const spell = isSpellSlot(slot) ? content.get('spell', value) : null;
      const weapon = weaponOf(slot, value, context);
      const mastery = weapon?.data.weapon?.mastery;
      const rules = labels.text(descriptionOf(slot, value, context));
      const fact = spell ? spellFact(spell, context) : mastery ? dictionary.vocabulary.masteries[mastery] : rules ? teaser(rules) : undefined;
      const level = spell?.data.level ?? 0;
      return {
        value,
        name: labels.pick(slot, value, resolved),
        level,
        school: spell?.data.school,
        line: level > 0 ? [spellLevelLabel(level, dictionary), fact].filter(Boolean).join(', ') : fact,
        fact,
        origin: labels.origin(value),
        picture: spell ? thingPicture('spell', spell, SCHOOL_ICONS[spell.data.school]) : weapon ? thingPicture('item', weapon, 'slot-weapon') : picture?.(value),
        words: spell ? [spell.data.ritual && spellPicker.ritual, spell.data.concentration && spellPicker.concentration].filter(Boolean).join(' ') : '',
        info: Boolean(spell || weapon?.data.weapon || rules),
      };
    });
  };
}

/** Lists of leveled spells stand by level, with the slots to cast them; a feat's one spell needs no heads */
export const standsByLevel = ({ kind, count }: ChoiceSlot): boolean => kind === 'spell' && count > 1;

/** What stands around the choice of spells: the slots the character has when rested, with homebrew ones, and the spells it can cast without preparing them */
export const spellFrameOf = ({ build }: ResolvedBuild, content: RulesContent): { slots: SpellSlots; always: ReadonlySet<string> } => {
  const sheet = deriveCharacterSheet(build, content);
  return { slots: spellSlotsOf(sheet.spellcastingClasses), always: alwaysReady(sheet) };
};

export const useSpellFrame = (resolved: ResolvedBuild, content: RulesContent) => useMemo(() => spellFrameOf(resolved, content), [resolved, content]);

/** By level and name; options of the rules keep their order */
export const inOrder = (slot: ChoiceSlot, options: SwapOption[]): SwapOption[] =>
  isSpellSlot(slot) || slot.kind === 'weapon-mastery' || slot.kind === 'feat' ? [...options].sort((a, b) => a.level - b.level || compareLabels(a.name, b.name)) : options;

/** The search and the filters a list of spells has */
export interface SwapFilter {
  query: string;
  level: string;
  school: string;
}

export const NO_FILTER: SwapFilter = { query: '', level: 'all', school: 'all' };

export function filterOptions<T extends Pick<SwapOption, 'name' | 'words' | 'level' | 'school'>>(options: readonly T[], { query, level, school }: SwapFilter): T[] {
  const needle = query.trim().toLocaleLowerCase();
  return options.filter((option) => `${option.name} ${option.words}`.toLocaleLowerCase().includes(needle) && (level === 'all' || String(option.level) === level) && (school === 'all' || option.school === school));
}

/** What the info button of a pick opens */
export function SwapDetails({ slot, value, context, onClose }: { slot: ChoiceSlot; value: string; context: SwapContext; onClose: () => void }) {
  const { content, labels, dictionary, resolved } = context;
  const spell = isSpellSlot(slot) ? content.get('spell', value) : null;
  const weapon = weaponOf(slot, value, context)?.data.weapon;
  const text = labels.text(descriptionOf(slot, value, context));
  return (
    <DetailDrawer
      open
      title={labels.pick(slot, value, resolved)}
      subtitle={spell ? spellSubtitle(spell, dictionary) : undefined}
      picture={spell ? <SpellPicture spell={spell} /> : undefined}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
    >
      {spell ? (
        <SpellDetails spell={spell} labels={labels} dictionary={dictionary} />
      ) : (
        <div className="space-y-4">
          {weapon && <ChoiceFacts facts={weaponFacts(weapon, dictionary)} />}
          {weapon?.mastery && (
            <p className="text-sm text-fg">
              <strong>{dictionary.vocabulary.masteries[weapon.mastery]}</strong> {plainTerm(termText(weapon.mastery, dictionary))}
            </p>
          )}
          {text && <RulesText text={text} />}
          {!value.startsWith('campaign:') && <SrdNotice dictionary={dictionary} />}
        </div>
      )}
    </DetailDrawer>
  );
}
