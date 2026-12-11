/**
 * Draft state of the content wizard for every kind, and its conversion from
 * templates and stored data to payload data.
 */
import type { CampaignContentVisibility } from '../../../types/database.types';
import { localize, toFeatCategory, type FeatCategory, type LocalizedText } from '../../../lib/srd/content';
import type { BackgroundData, ClassData, FeatData, ItemData, MonsterData, SpeciesData, SpellData, SubclassData } from '../../../lib/srd/schema';
import {
  blankCreature,
  blankItem,
  blankCommoner,
  blankSpell,
  creatureFromMonster,
  creatureToMonster,
  type StatBlockNames,
  itemFromData,
  itemToData,
  spellFromData,
  spellToData,
  type CreatureForm,
  type ItemForm,
  type CommonerForm,
  type SpellForm,
  type WizardKind,
} from '../../../lib/campaignContent/drafts';
import {
  backgroundFromData,
  backgroundToData,
  blankBackground,
  blankClass,
  blankFeat,
  blankSpecies,
  blankSubclass,
  classFromData,
  classToData,
  featFromData,
  featToData,
  speciesFromData,
  speciesToData,
  subclassFromData,
  subclassToData,
  type BackgroundForm,
  type ClassForm,
  type FeatForm,
  type SpeciesForm,
  type SubclassForm,
} from '../../../lib/campaignContent/optionDrafts';

export interface ContentDraft {
  name: string;
  description: string;
  visibility: CampaignContentVisibility;
  /** Slug of the SRD entry the draft started from */
  template: string | null;
  /** New content from a template: replace the SRD entry in this campaign */
  variant: boolean;
  creature: CreatureForm;
  spell: SpellForm;
  item: ItemForm;
  commoner: CommonerForm;
  class: ClassForm;
  subclass: SubclassForm;
  species: SpeciesForm;
  background: BackgroundForm;
  feat: FeatForm;
}

export const textOf = (value: LocalizedText | undefined, lang: string): string => (value ? localize(value, lang, ['en']) : '');

export function blankDraft(kind: WizardKind, lang: string): ContentDraft {
  return {
    name: '',
    description: '',
    // Creatures are usually secret; everything else is meant for the party
    visibility: kind === 'creature' ? 'gm' : 'party',
    template: null,
    variant: false,
    creature: blankCreature(lang),
    spell: blankSpell(),
    item: blankItem(),
    commoner: blankCommoner(),
    class: blankClass(),
    subclass: blankSubclass(),
    species: blankSpecies(),
    background: blankBackground(),
    feat: blankFeat(),
  };
}

/** Puts entry data into the form of its kind; `category` is the feat category of SRD feats */
export function withData(draft: ContentDraft, kind: WizardKind, data: Record<string, unknown>, lang: string, category?: string, names?: StatBlockNames): ContentDraft {
  switch (kind) {
    case 'creature':
      return { ...draft, creature: creatureFromMonster(data as unknown as MonsterData, lang, names) };
    case 'spell':
      return { ...draft, spell: spellFromData(data as unknown as SpellData, lang) };
    case 'item':
      return { ...draft, item: itemFromData(data as unknown as ItemData, lang) };
    case 'class':
      return { ...draft, class: classFromData(data as unknown as ClassData, lang) };
    case 'subclass':
      return { ...draft, subclass: subclassFromData(data as unknown as SubclassData, lang) };
    case 'species':
      return { ...draft, species: speciesFromData(data as unknown as SpeciesData, lang) };
    case 'background':
      return { ...draft, background: backgroundFromData(data as unknown as BackgroundData) };
    case 'feat': {
      const feat = data as unknown as FeatData;
      const featCategory: FeatCategory = feat.category ?? toFeatCategory(category) ?? 'general';
      return { ...draft, feat: featFromData(feat, featCategory, lang) };
    }
    default:
      return draft;
  }
}

/** Payload data of every kind except commoners */
export function draftData(kind: Exclude<WizardKind, 'commoner'>, draft: ContentDraft, lang: string): object {
  switch (kind) {
    case 'creature':
      return creatureToMonster(draft.creature, lang);
    case 'spell':
      return spellToData(draft.spell, lang);
    case 'item':
      return itemToData(draft.item, lang);
    case 'class':
      return classToData(draft.class, lang);
    case 'subclass':
      return subclassToData(draft.subclass, lang);
    case 'species':
      return speciesToData(draft.species, lang);
    case 'background':
      return backgroundToData(draft.background);
    case 'feat':
      return featToData(draft.feat, lang);
  }
}
