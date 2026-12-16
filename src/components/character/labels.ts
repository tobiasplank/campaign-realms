/**
 * Display texts for rules values: content names in the user's language,
 * vocabulary from the i18n dictionary, and descriptions of choice slots.
 * The rules engine itself never returns texts (see Issue in types.ts).
 */
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { localize, parseContentRef, type ContentKind, type LocalizedText } from '../../lib/srd/content';
import type { TakenSource } from '../../lib/rules/srd521/sources';
import { refKey, type RulesContent } from '../../lib/rules/srd521/content';
import type { ResolvedBuild } from '../../lib/rules/srd521/choices';
import type { ChoiceSlot, DerivedFeature, Issue } from '../../lib/rules/srd521/types';
import { formerLineage, type CharacterReferences } from '../../lib/rules/srd521/references';
import type { EquipmentOption } from '../../lib/srd/schema';

export interface RulesLabels {
  text: (value: LocalizedText | undefined) => string;
  entry: (kind: ContentKind, ref: string | null | undefined) => string;
  ability: (key: string) => string;
  abilityShort: (key: string) => string;
  skill: (key: string) => string;
  slotTitle: (slot: ChoiceSlot) => string;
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
}

const lookup = (table: Record<string, string>, key: string): string => table[key] ?? key;

/**
 * `references` (from the sheet) names choices from a previous campaign
 * (`former:<lineageId>`), which no content resolves.
 */
export function createRulesLabels(dictionary: TranslationDictionary, locale: string, content: RulesContent, references: CharacterReferences = {}): RulesLabels {
  const rules = dictionary.rules;
  const choices = dictionary.characterWizard.choices;
  const text = (value: LocalizedText | undefined) => (value ? localize(value, locale, ['en']) : '');
  const formerName = (ref: string): string | null => {
    const lineage = formerLineage(ref);
    if (!lineage) return null;
    return references[lineage] ? text(references[lineage].name) : choices.formerCampaign;
  };
  const entry = (kind: ContentKind, ref: string | null | undefined) => {
    if (!ref) return '';
    const former = formerName(ref);
    if (former !== null) return references[formerLineage(ref) ?? ''] ? `${former} (${choices.formerCampaign})` : former;
    const found = content.get(kind, ref);
    if (found) return text(found.name);
    // Campaign content this character can't use: never show its id
    return parseContentRef(ref)?.source === 'campaign' ? choices.unavailableContent : refKey(ref);
  };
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
    takenSource,
    ability: (key) => lookup(rules.abilities, key),
    abilityShort: (key) => lookup(rules.abilityShort, key),
    skill: (key) => lookup(rules.skills, key),
    slotTitle,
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
    modifier: (value) => (value >= 0 ? `+${value}` : `${value}`),
    gp,
  };
}

export function featureName(feature: DerivedFeature, content: RulesContent, labels: RulesLabels): string {
  if (feature.source === 'class') {
    return labels.text(content.get('class', feature.ref)?.data.features.find((item) => item.key === feature.key)?.name) || feature.key;
  }
  if (feature.source === 'subclass') {
    return labels.text(content.get('subclass', feature.ref)?.data.features.find((item) => item.key === feature.key)?.name) || feature.key;
  }
  if (feature.source === 'species') {
    return labels.text(content.get('species', feature.ref)?.data.traits.find((item) => item.key === feature.key)?.name) || feature.key;
  }
  return labels.text(content.get('feat', feature.ref)?.data.benefits.find((item) => item.key === feature.key)?.name) || feature.key;
}

/** Rules text of a derived feature */
export function featureDescription(feature: DerivedFeature, content: RulesContent, labels: RulesLabels): string {
  if (feature.source === 'class') return labels.text(content.get('class', feature.ref)?.data.features.find((item) => item.key === feature.key)?.description);
  if (feature.source === 'subclass') return labels.text(content.get('subclass', feature.ref)?.data.features.find((item) => item.key === feature.key)?.description);
  if (feature.source === 'species') return labels.text(content.get('species', feature.ref)?.data.traits.find((item) => item.key === feature.key)?.description);
  return labels.text(content.get('feat', feature.ref)?.data.benefits.find((item) => item.key === feature.key)?.description);
}
