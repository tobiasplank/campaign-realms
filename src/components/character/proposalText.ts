/**
 * What a proposed change says and what it does to the sheet, as plain texts
 * (plan section 7.11, and 20261222_plan_assistant_reading_and_book_content.md,
 * step 6). The player's panel, the DM's view, the level-up and the
 * assistant show changes with the same words. No React here: the assistant
 * bundles this file.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characterWizard';
import '../../i18n/parts/characterEdits';
import '../../i18n/parts/characters';
import '../../i18n/parts/logs';
import { ABILITIES, type Ability } from '../../lib/srd/schema';
import type { ContentKind } from '../../lib/srd/content';
import { resolveBuild, type ResolvedBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { applyChange, type BuildChange, type ProfilePatch, type ProposalItem } from '../../lib/rules/srd521/proposals';
import { TRAINING_KINDS, type CharacterBuild, type CharacterSheet, type TrainingListKind } from '../../lib/rules/srd521/types';
import { formatMessage } from '../../lib/ui/format';
import { companionLabel, trainingKindLabel, trainingLabel, type RulesLabels } from './labels';
import { PROFILE_ORDER, type ProfileFactKey } from './sheet/profileFacts';

export interface Difference {
  label: string;
  before: string;
  after: string;
  /** Of a list: what it no longer holds and what is new in it */
  lost?: string[];
  gained?: string[];
}

const NONE = '-';

/** What a change does to the derived sheet */
export function sheetDifferences(before: CharacterSheet, after: CharacterSheet, labels: RulesLabels, dictionary: TranslationDictionary): Difference[] {
  const t = dictionary.proposals.fields;
  const result: Difference[] = [];
  const add = (label: string, a: string | number, b: string | number) => {
    if (String(a) !== String(b)) result.push({ label, before: String(a), after: String(b) });
  };
  const list = (names: string[]) => [...new Set(names)].sort();
  const addList = (label: string, a: string[], b: string[]) => {
    const lost = a.filter((name) => !b.includes(name));
    const gained = b.filter((name) => !a.includes(name));
    if (lost.length + gained.length > 0) result.push({ label, before: a.join(', ') || NONE, after: b.join(', ') || NONE, lost, gained });
  };
  const entries = (kind: ContentKind, refs: readonly string[]) => list(refs.map((ref) => labels.entry(kind, ref)));

  add(t.level, before.level, after.level);
  for (const ability of ABILITIES) add(labels.ability(ability), before.abilities[ability].score, after.abilities[ability].score);
  add(t.hitPoints, before.hitPoints.max, after.hitPoints.max);
  add(t.armorClass, before.armorClass.value, after.armorClass.value);
  add(t.speed, before.speed, after.speed);
  for (const ability of ABILITIES) {
    add(formatMessage(t.save, { ability: labels.abilityShort(ability) }), labels.modifier(before.abilities[ability].save), labels.modifier(after.abilities[ability].save));
  }
  const skills = (sheet: CharacterSheet, key: 'proficient' | 'expertise') =>
    list(Object.entries(sheet.skills).flatMap(([skill, value]) => (value[key] ? [labels.skill(skill)] : [])));
  addList(t.skills, skills(before, 'proficient'), skills(after, 'proficient'));
  addList(t.expertise, skills(before, 'expertise'), skills(after, 'expertise'));
  // The whole categories from every source: an added one the class already gives changes nothing
  const words = (kind: TrainingListKind, values: readonly string[]) => values.map((value) => trainingLabel(kind, value, labels, dictionary));
  const weapons = (sheet: CharacterSheet) => list([...words('weaponCategories', sheet.proficiencies.weaponCategories), ...words('weapons', sheet.extraTraining?.weapons ?? [])]);
  addList(t.weapons, weapons(before), weapons(after));
  addList(dictionary.characters.view.armor, list(words('armor', before.proficiencies.armor)), list(words('armor', after.proficiencies.armor)));
  addList(t.languages, entries('language', before.proficiencies.languages), entries('language', after.proficiencies.languages));
  addList(t.tools, entries('item', before.proficiencies.tools), entries('item', after.proficiencies.tools));
  add(t.spellSaveDc, before.spellcasting?.saveDc ?? NONE, after.spellcasting?.saveDc ?? NONE);
  const spells = (sheet: CharacterSheet) =>
    entries('spell', sheet.spellcastingClasses.flatMap((info) => [...info.knownCantrips, ...info.preparedList, ...(info.spellbook ?? [])]));
  addList(t.spells, spells(before), spells(after));
  addList(t.feats, entries('feat', before.feats), entries('feat', after.feats));
  // The inventory starts from it, so a new background changes what the character owns
  const equipment = (sheet: CharacterSheet) =>
    list([...sheet.equipment.items.map((line) => `${line.quantity} ${labels.entry('item', line.item)}`), ...(sheet.equipment.coins > 0 ? [labels.gp(sheet.equipment.coins)] : [])]);
  addList(t.equipment, equipment(before), equipment(after));
  return result;
}

export interface ChangeTexts {
  dictionary: TranslationDictionary;
  labels: RulesLabels;
  creatureName: (creature: string) => string;
  lang: string;
}

/**
 * One line that says what a change does. `resolved` are the builds the
 * choice may stand in, the build after the change first: a new species
 * opens choices the former build doesn't have.
 */
export function describeChange(change: BuildChange, resolved: readonly ResolvedBuild[], { dictionary, labels, creatureName, lang }: ChangeTexts): string {
  const t = dictionary.proposals;
  const picks = (slotId: string, values: readonly string[]) =>
    values
      .map((value) => {
        const build = resolved.find((candidate) => candidate.slots.some((slot) => slot.id === slotId));
        const slot = build?.slots.find((candidate) => candidate.id === slotId);
        return build && slot ? labels.pick(slot, value, build) : value;
      })
      .join(', ');
  const scores = (values: Partial<Record<Ability, number>>, text: (value: number) => string) =>
    ABILITIES.flatMap((ability) => (values[ability] === undefined ? [] : [`${labels.abilityShort(ability)} ${text(values[ability])}`])).join(', ');
  const increases = (values: Partial<Record<Ability, number>>) =>
    new Intl.ListFormat(lang).format(
      ABILITIES.flatMap((ability) => (values[ability] ? [{ ability, points: values[ability] ?? 0 }] : []))
        .sort((a, b) => b.points - a.points)
        .map(({ ability, points }) => formatMessage(dictionary.characters.increases.byPoints, { ability: labels.ability(ability), points })),
    );

  switch (change.kind) {
    case 'note':
      return t.noChange;
    case 'level':
      return formatMessage(t.levelTo, { level: change.to });
    case 'field':
      return labels.entry(change.field, change.to);
    case 'companion':
      return formatMessage(t.companion, { companion: companionLabel(change.name, creatureName(change.creature)) });
    case 'remove':
      return formatMessage(t.remove, { names: picks(change.slotId, change.picks) });
    case 'pick': {
      const to = picks(change.slotId, [change.to]);
      return change.from ? formatMessage(t.replace, { from: picks(change.slotId, [change.from]), to }) : to;
    }
    case 'choice':
      return change.picks.length > 0 ? picks(change.slotId, change.picks) : t.cleared;
    case 'abilities':
      return formatMessage(t.finalScores, { scores: scores(change.base, String) });
    case 'background-bonus':
      return Object.keys(change.bonus).length > 0 ? formatMessage(t.backgroundBonus, { scores: increases(change.bonus) }) : t.cleared;
    case 'story':
      return dictionary.characterWizard.detailsStep.fields[change.field];
    case 'alignment':
      return dictionary.rules.alignments[change.to];
    case 'profile':
      return profilePatchFacts(change.profile, dictionary)
        .map(({ label, value }) => `${label}: ${value || t.storyEmpty}`)
        .join(' · ');
    case 'training':
      return TRAINING_KINDS.flatMap((kind) => {
        const refs = change.training[kind];
        return refs ? [`${trainingKindLabel(kind, dictionary)}: ${refs.map((ref) => trainingLabel(kind, ref, labels, dictionary)).join(', ') || t.trainingNone}`] : [];
      }).join(' · ');
  }
}

/** The fields of a profile change with their labels, in the order of the sheet; `value` is empty for a cleared field */
export function profilePatchFacts(patch: ProfilePatch, dictionary: TranslationDictionary): { key: ProfileFactKey; label: string; value: string }[] {
  const labels = dictionary.characterWizard.detailsStep.profile;
  return PROFILE_ORDER.flatMap((key) => {
    if (patch[key] === undefined) return [];
    const value = key === 'lifestyle' ? (patch.lifestyle ? dictionary.rules.lifestyles[patch.lifestyle] : '') : (patch[key] ?? '');
    return [{ key, label: labels[key], value }];
  });
}

export interface ItemStep {
  item: ProposalItem;
  before: CharacterBuild;
  after: CharacterBuild;
}

/**
 * The build before and after every item. Items build on each other (a new
 * species, then its choices), so each one starts from the items before it;
 * declined ones are left out.
 */
export function proposalSteps(base: CharacterBuild, items: readonly ProposalItem[], declined: (id: string) => boolean = () => false): ItemStep[] {
  let current = base;
  return items.map((item) => {
    const step = { item, before: current, after: applyChange(current, item.change) };
    if (!declined(item.id)) current = step.after;
    return step;
  });
}

/** The builds a change's labels are looked up in, the one after it first */
export const stepBuilds = (step: ItemStep, content: RulesContent): ResolvedBuild[] => [resolveBuild(step.after, content), resolveBuild(step.before, content)];

/**
 * What a change is about, in the reader's language. Items written in the
 * app carry their own words (the problem they solve); those of the assistant
 * have none, so everyone reads this title.
 */
export function changeTitle(step: ItemStep, content: RulesContent, labels: RulesLabels, dictionary: TranslationDictionary): string {
  const { change } = step.item;
  const fields = dictionary.campaignLogs.fields;
  switch (change.kind) {
    case 'field':
      return fields[change.field];
    case 'choice': {
      const slot = stepBuilds(step, content).flatMap((build) => build.slots).find((candidate) => candidate.id === change.slotId);
      return slot ? labels.slotTitle(slot) : change.slotId;
    }
    case 'abilities':
      return dictionary.proposals.scoresTitle;
    case 'background-bonus':
      return fields.background;
    case 'story':
      return dictionary.characterWizard.detailsStep.storyTitle;
    case 'alignment':
      return dictionary.characters.review.fields.alignment;
    case 'profile':
      return dictionary.characterWizard.detailsStep.profileTitle;
    case 'training':
      return dictionary.characters.trainingFromDm;
    default:
      return '';
  }
}
