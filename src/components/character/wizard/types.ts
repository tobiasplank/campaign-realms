import type { TranslationDictionary } from '../../../i18n/en';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import type { ResolvedBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { StoryField } from '../../../lib/rules/srd521/parse';
import type { RulesLabels } from '../labels';

/** Everything the wizard edits; split into the card, sheet and story sections when saved */
export interface CharacterDraft {
  build: CharacterBuild;
  notes: string;
  name: string;
  portrait: { path: string; key: string } | null;
  story: Record<StoryField, string>;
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
}

export const updateBuild = (data: CharacterDraft, patch: Partial<CharacterBuild>): Partial<CharacterDraft> => ({
  build: { ...data.build, ...patch },
});
