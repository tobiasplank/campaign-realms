/**
 * Draft state of the content wizard for every kind, and its conversion from
 * templates and stored data to payload data.
 */
import type { EntrySource } from '../../../lib/campaignContent/payload';
import type { CampaignContentVisibility } from '../../../types/database.types';
import { localize, toFeatCategory, type FeatCategory, type LocalizedText } from '../../../lib/srd/content';
import { parseContentData, type ContentDataByKind } from '../../../lib/srd/schema';
import {
  blankCreature,
  blankItem,
  blankCommoner,
  blankSpell,
  creatureFromMonster,
  creatureToMonster,
  type StatBlockNames,
  itemFromData,
  itemInPieces,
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
  blankLanguage,
  blankSpecies,
  blankSubclass,
  classFromData,
  classToData,
  featFromData,
  featToData,
  languageFromData,
  languageToData,
  speciesFromData,
  speciesToData,
  subclassFromData,
  subclassToData,
  type BackgroundForm,
  type ClassForm,
  type FeatForm,
  type LanguageForm,
  type SpeciesForm,
  type SubclassForm,
} from '../../../lib/campaignContent/optionDrafts';

export interface ContentDraft {
  name: string;
  description: string;
  visibility: CampaignContentVisibility;
  /** Where the content comes from; `none` when nobody said */
  source: { kind: EntrySource['kind'] | 'none'; text: string };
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
  language: LanguageForm;
}

export const textOf = (value: LocalizedText | undefined, lang: string): string => (value ? localize(value, lang, ['en']) : '');

export function blankDraft(kind: WizardKind, lang: string): ContentDraft {
  return {
    name: '',
    description: '',
    // Creatures are usually secret; everything else is meant for the party
    visibility: kind === 'creature' ? 'gm' : 'party',
    source: { kind: 'none', text: '' },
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
    language: blankLanguage(),
  };
}

const kindOf = (value: unknown): string => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

/** True when `value` has every key of `template` with a value of the same kind (nulls in the template take anything) */
function hasShapeOf(value: unknown, template: unknown): boolean {
  if (template === null) return true;
  if (kindOf(value) !== kindOf(template)) return false;
  if (kindOf(template) !== 'object' || typeof template !== 'object' || typeof value !== 'object' || value === null) return true;
  return Object.entries(template).every(([key, entry]) => entry === undefined || hasShapeOf(Object.getOwnPropertyDescriptor(value, key)?.value, entry));
}

/**
 * A draft stashed in this tab (`handoff.ts`): it must have the shape of a
 * blank draft of this code version, so a stash from an older version is
 * dropped instead of breaking the wizard. The values are form state the
 * wizard validates again on save.
 */
export function isStashedDraftData(value: unknown, lang: string): value is ContentDraft {
  return hasShapeOf(value, blankDraft('creature', lang));
}

/** Whether the new entry stands in for its template in the campaign, or is one of its own */
export const asVariant = (draft: ContentDraft, variant: boolean): ContentDraft => ({ ...draft, variant, ...(draft.template ? { item: itemInPieces(draft.item, draft.template, variant) } : {}) });

/** Puts entry data into the form of its kind; `category` is the feat category of SRD feats */
export function withData(draft: ContentDraft, kind: WizardKind, data: Record<string, unknown>, lang: string, category?: string, names?: StatBlockNames): ContentDraft {
  // Data that fails its kind's checks leaves the form as it is
  const form = <K extends keyof ContentDataByKind>(of: K, apply: (value: ContentDataByKind[K]) => ContentDraft): ContentDraft => {
    const parsed = parseContentData(of, data);
    return parsed ? apply(parsed) : draft;
  };
  switch (kind) {
    case 'creature':
      return form('monster', (value) => ({ ...draft, creature: creatureFromMonster(value, lang, names) }));
    case 'spell':
      return form('spell', (value) => ({ ...draft, spell: spellFromData(value, lang) }));
    case 'item':
      return form('item', (value) => ({ ...draft, item: itemFromData(value, lang) }));
    case 'class':
      return form('class', (value) => ({ ...draft, class: classFromData(value, lang) }));
    case 'subclass':
      return form('subclass', (value) => ({ ...draft, subclass: subclassFromData(value, lang) }));
    case 'species':
      return form('species', (value) => ({ ...draft, species: speciesFromData(value, lang) }));
    case 'background':
      return form('background', (value) => ({ ...draft, background: backgroundFromData(value) }));
    case 'feat':
      return form('feat', (feat) => {
        const featCategory: FeatCategory = feat.category ?? toFeatCategory(category) ?? 'general';
        return { ...draft, feat: featFromData(feat, featCategory, lang) };
      });
    case 'language':
      return form('language', (value) => ({ ...draft, language: languageFromData(value, lang) }));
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
    case 'language':
      return languageToData(draft.language, lang);
  }
}
