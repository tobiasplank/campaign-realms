/**
 * Display texts for rules values: content names in the user's language,
 * vocabulary from the i18n dictionary, and descriptions of choice slots.
 * The rules engine itself never returns texts (see Issue in types.ts).
 */
import type { TranslationDictionary } from '../../i18n/en';
import { createEntryNames } from './entryNames';
import '../../i18n/parts/characterWizard';
import '../../i18n/parts/characters';
import { formatMessage } from '../../lib/ui/format';
import { localize, parseContentRef, type ContentKind, type LocalizedText } from '../../lib/srd/content';
import type { TakenSource } from '../../lib/rules/srd521/sources';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { ResolvedBuild } from '../../lib/rules/srd521/choices';
import { isTrainingRefKind, type ChoiceSlot, type DerivedFeature, type Issue, type TrainingListKind } from '../../lib/rules/srd521/types';
import type { CharacterReferences } from '../../lib/rules/srd521/references';
import type { BackgroundData, EquipmentOption } from '../../lib/srd/schema';

/** Name of a kind of proficiency a Dungeon Master may add */
export function trainingKindLabel(kind: TrainingListKind, dictionary: TranslationDictionary): string {
  const { view } = dictionary.characters;
  if (isTrainingRefKind(kind)) return view[kind];
  return kind === 'armor' ? view.armor : view.trainingKinds[kind];
}

/** One added proficiency: the entry's name, or the word of the rules */
export function trainingLabel(kind: TrainingListKind, value: string, labels: Pick<RulesLabels, 'entry' | 'skill' | 'ability'>, dictionary: TranslationDictionary): string {
  switch (kind) {
    case 'weapons':
    case 'tools':
      return labels.entry('item', value);
    case 'languages':
      return labels.entry('language', value);
    case 'weaponCategories':
      return lookup(dictionary.rules.weaponCategories, value);
    case 'armor':
      return lookup(dictionary.rules.armorTraining, value);
    case 'skills':
    case 'expertise':
      return labels.skill(value);
    case 'saves':
      return labels.ability(value);
  }
}

export interface RulesLabels {
  text: (value: LocalizedText | undefined) => string;
  entry: (kind: ContentKind, ref: string | null | undefined) => string;
  /** "Campaign" for content of the campaign, undefined for SRD options */
  origin: (ref: string) => string | undefined;
  ability: (key: string) => string;
  abilityShort: (key: string) => string;
  skill: (key: string) => string;
  slotTitle: (slot: ChoiceSlot) => string;
  /** The same in two parts: what is chosen, and the class, feature or trait that asks for it (null where the title says it) */
  slotParts: (slot: ChoiceSlot) => { title: string; source: string | null };
  pick: (slot: ChoiceSlot, value: string, resolved: ResolvedBuild) => string;
  /** Why an option is taken: "From background: Criminal", "Already chosen: Skills" */
  takenSource: (source: TakenSource, resolved: ResolvedBuild) => string;
  /** Lines of a starting equipment option (items, then coins); empty for other slots */
  equipmentLines: (slot: ChoiceSlot, value: string, resolved: ResolvedBuild) => string[];
  issue: (issue: Issue) => string;
  /** Class line of a card: the class name, or "Fighter 3 / Wizard 2" with several classes */
  classes: (classes: readonly { ref: string; level: number }[]) => string;
  modifier: (value: number) => string;
  gp: (copper: number) => string;
  /** The feat a background gives: "Origin feat: Alert", or the choice it offers ("Feat of your choice: Alert, Lucky or any General feat") */
  backgroundFeat: (data: BackgroundData) => string;
  /** A species trait with its picked option: "Draconic Ancestry: Gold" */
  traitOption: (trait: string, option: string) => string;
}

/** "Bruno (Mastiff)"; just the creature while nobody gave it a name of its own */
export const companionLabel = (name: string, creature: string): string => (name === creature ? name : `${name} (${creature})`);

const lookup = (table: Record<string, string>, key: string): string => table[key] ?? key;

/**
 * `references` (from the sheet) names choices from a previous campaign
 * (`former:<lineageId>`), which no content resolves, and campaign content
 * that was locked again or deleted.
 */
export function createRulesLabels(dictionary: TranslationDictionary, locale: string, content: RulesContent, references: CharacterReferences = {}): RulesLabels {
  const rules = dictionary.rules;
  const choices = dictionary.characterWizard.choices;
  const text = (value: LocalizedText | undefined) => (value ? localize(value, locale, ['en']) : '');
  const { entry, former: formerName } = createEntryNames(dictionary, locale, content, references);
  const gp = (copper: number) => formatMessage(choices.equipmentCoins, { gp: Math.round(copper) / 100 });

  const equipmentParts = (option: EquipmentOption): string[] => {
    const parts = option.items.map((item) => {
      if ('item' in item) {
        const name = entry('item', content.resolve('item', item.item));
        return item.quantity > 1 ? `${item.quantity} ${name}` : name;
      }
      if (item.matchesToolChoice) return choices.equipmentMatchesTool;
      const groups = new Intl.ListFormat(locale, { type: 'disjunction' }).format(item.groups.map((group) => lookup(rules.itemGroups, group)));
      return formatMessage(choices.equipmentAnyOf, { groups });
    });
    if (option.coins > 0) parts.push(gp(option.coins));
    return parts;
  };
  const describeEquipment = (option: EquipmentOption): string => equipmentParts(option).join(', ');

  const equipmentLines = (slot: ChoiceSlot, value: string, resolved: ResolvedBuild): string[] => {
    if (slot.kind !== 'equipment-option') return [];
    const data = slot.source === 'class' ? resolved.classEntry?.data : resolved.background?.data;
    const option = data?.startingEquipment.find((candidate) => candidate.key === value);
    return option ? equipmentParts(option) : [];
  };

  const pick = (slot: ChoiceSlot, value: string, resolved: ResolvedBuild): string => {
    switch (slot.kind) {
      case 'skill':
      case 'expertise':
        return lookup(rules.skills, value);
      case 'skill-or-tool':
        return rules.skills[value as keyof typeof rules.skills] ?? entry('item', value);
      case 'ability':
      case 'ability-increase':
        return lookup(rules.abilities, value);
      case 'size':
        return lookup(rules.sizes, value);
      case 'option':
      case 'species-option':
      case 'class-option':
        return text(slot.optionLabels?.[value]) || value;
      case 'language':
        return entry('language', value);
      case 'feat':
        return entry('feat', value);
      case 'subclass':
        return entry('subclass', value);
      case 'cantrip':
      case 'spell':
      case 'spellbook':
      case 'spellbook-copy':
        return entry('spell', value);
      case 'tool':
      case 'item':
      case 'weapon-mastery':
        return entry('item', value);
      case 'equipment-option': {
        const data = slot.source === 'class' ? resolved.classEntry?.data : resolved.background?.data;
        const option = data?.startingEquipment.find((candidate) => candidate.key === value);
        return option ? describeEquipment(option) : value;
      }
    }
  };

  const slotTitle = (slot: ChoiceSlot): string => {
    const kind = lookup(rules.choiceKinds, slot.kind);
    const label = text(slot.label);
    return label && label !== kind ? `${label}: ${kind}` : kind;
  };

  const slotParts = (slot: ChoiceSlot) => {
    const kind = lookup(rules.choiceKinds, slot.kind);
    const label = text(slot.label);
    if (!label || label === kind) return { title: kind, source: null };
    // "Option" alone says nothing: there the feature is the title
    return slot.kind === 'option' || slot.kind === 'species-option' || slot.kind === 'class-option' ? { title: label, source: null } : { title: kind, source: label };
  };

  const takenSource = (source: TakenSource, resolved: ResolvedBuild): string => {
    if (source.kind === 'always-prepared') return choices.takenAlwaysPrepared;
    if (source.kind === 'slot') {
      const slot = resolved.slots.find((candidate) => candidate.id === source.slotId);
      return formatMessage(choices.takenInSlot, { slot: slot ? slotTitle(slot) : source.slotId });
    }
    // Campaign references carry no kind; the resolved build knows it.
    const owners: Array<[keyof typeof choices.sourceKinds, string | undefined]> = [
      ['class', resolved.classEntry?.ref],
      ['subclass', resolved.subclass?.ref],
      ['species', resolved.species?.ref],
      ['background', resolved.background?.ref],
    ];
    const owner = owners.find(([, ref]) => ref === source.ref)?.[0] ?? (resolved.feats.some((feat) => feat.ref === source.ref) ? 'feat' : null);
    if (!owner) return entry(parseContentRef(source.ref)?.source === 'srd' ? (parseContentRef(source.ref) as { kind: ContentKind }).kind : 'feat', source.ref);
    return formatMessage(choices.takenFrom, { kind: choices.sourceKinds[owner], name: entry(owner, source.ref) });
  };

  return {
    text,
    entry,
    origin: (ref) => (parseContentRef(ref)?.source === 'campaign' ? choices.campaignOrigin : undefined),
    takenSource,
    ability: (key) => lookup(rules.abilities, key),
    abilityShort: (key) => lookup(rules.abilityShort, key),
    skill: (key) => lookup(rules.skills, key),
    slotTitle,
    slotParts,
    pick,
    equipmentLines,
    issue: (issue) => {
      const template = (rules.issues as Record<string, string>)[issue.code] ?? rules.issues.fallback;
      const ref = issue.params?.ref;
      // Multiclass issues name the class; other issues name only former campaign content.
      const name = typeof ref === 'string' ? (formerName(ref) ?? (issue.code.startsWith('multiclass.') ? entry('class', ref) : null)) : null;
      return formatMessage(template, { ...issue.params, ...(name !== null ? { name } : {}) });
    },
    classes: (classes) =>
      classes.length === 1 ? entry('class', classes[0].ref) : classes.map((cls) => `${entry('class', cls.ref)} ${cls.level}`).join(' / '),
    modifier: (value) => (value >= 0 ? `+${value}` : `−${-value}`),
    gp,
    backgroundFeat: (data) => {
      const origin = dictionary.characterWizard.originStep;
      if (data.feat) return formatMessage(origin.feat, { feat: entry('feat', content.resolve('feat', data.feat.feat)) });
      const listed = (data.featChoice?.feats ?? []).map((feat) => content.resolve('feat', feat)).filter((ref): ref is string => ref !== null);
      const names = listed.map((ref) => entry('feat', ref));
      const category = data.featChoice?.category;
      const all = category ? [...names, origin.anyFeat[category]] : names;
      return formatMessage(origin.featChoice, { feats: new Intl.ListFormat(locale, { type: 'disjunction' }).format(all) });
    },
    traitOption: (trait, option) => formatMessage(choices.traitOption, { trait, option }),
  };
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
