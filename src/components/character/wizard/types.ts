/**
 * Types shared by the character wizard steps (draft, step props, labels).
 */
import type { ReplacedPictures } from '../../../lib/characters/replacedPictures';
import type { TranslationDictionary } from '../../../i18n/en';
import type { PortraitRef } from '../../../lib/rules/srd521/parse';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import type { ResolvedBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterCardSection, CharacterProfile, StoryField } from '../../../lib/rules/srd521/parse';
import type { RulesLabels } from '../labels';
import type { CharacterReferences } from '../../../lib/rules/srd521/references';
import type { Companion } from '../../../lib/rules/srd521/companions';

/** Everything the wizard edits; split into the card, sheet and story sections when saved */
export interface CharacterDraft {
  build: CharacterBuild;
  notes: string;
  name: string;
  portrait: PortraitRef | null;
  /** Painted species portrait shown while no own portrait is uploaded (card `art`) */
  art?: string;
  /** The assistant's mark of the card, kept unchanged */
  ai?: CharacterCardSection['ai'];
  story: Record<StoryField, string>;
  /** Physical characteristics, lifestyle and faith (saved in the story section) */
  profile?: CharacterProfile;
  /** Kind and name of the campaign content the build names (plan section 7.9) */
  references: CharacterReferences;
  /** Companions are managed on the character page; the wizard keeps them unchanged */
  companions?: Companion[];
}

/** Shared props of every step */
export interface StepProps {
  data: CharacterDraft;
  update: (patch: Partial<CharacterDraft>) => void;
  content: RulesContent;
  resolved: ResolvedBuild;
  labels: RulesLabels;
  t: TranslationDictionary['characterWizard'];
  dictionary: TranslationDictionary;
  /** Portraits the draft gave up wait here for the save; wizards that store no portrait leave it out */
  pictures?: ReplacedPictures;
  /** Set while a DM role edits a player's character: only the player changes the portrait, and the story unless they share it */
  playerOnly?: PlayerOnly;
}

/** What stays with the player: the portrait, and the story when this text says so */
export interface PlayerOnly {
  story: string | null;
}
