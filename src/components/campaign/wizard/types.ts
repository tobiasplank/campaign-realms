/**
 * Data and props shared by the campaign wizard steps.
 */
import type { ReactNode } from 'react';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignModules } from '../../../types/database.types';
import type { ImageUploadValue } from '../../base/ImageUploadField';
import type { TranslationDictionary } from '../../../i18n/en';
import type { MessageRetention } from '../../../lib/campaign/messages';
import type { CampaignStorageInfo } from './StepStorage';
import type { CrownsData } from './StepCrowns';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import type { ApprovalMode } from '../../../lib/campaign/approvalMode';
import type { UnitChoice } from '../../../lib/campaign/units';
import type { EncounterOptions } from '../../../lib/encounters/settings';
import type { JournalModuleSettings } from '../../../lib/journal/entry';

export interface CampaignWizardFormData {
  title: string;
  description: string;
  languages: string[];
  thumbnail: ImageUploadValue;
  modules: CampaignModules;
  retention: MessageRetention;
  /** Retention of the campaign log */
  logRetention: MessageRetention;
  rules: CampaignCharacterRules;
  /** Unit system of the campaign's displays (module_settings.units) */
  units: UnitChoice;
  /** Players change prepared spells only after a rest (module_settings.spellChanges) */
  spellsAfterRest: boolean;
  /** When characters wait for a DM role's approval (module_settings.approval) */
  approval: ApprovalMode;
  /** Reaction time and fight history of the encounters module (module_settings.encounters, P8.3) */
  encounters: EncounterOptions;
  /** Who writes party entries of the journal module (module_settings.journal) */
  journal: JournalModuleSettings;
}

export type WizardMode = 'create' | 'settings';

/** Translations of the campaign wizard section */
export type CampaignWizardText = TranslationDictionary['campaignWizard'];

/** Props shared by all campaign wizard steps */
export interface CampaignStepProps {
  data: CampaignWizardFormData;
  update: (patch: Partial<CampaignWizardFormData>) => void;
  t: CampaignWizardText;
}

/** Props of the rules in the settings step */
export interface RulesStepProps extends CampaignStepProps {
  /** Stands below the choice that players enter experience points themselves */
  playerEntryNote?: ReactNode;
}

export interface CampaignWizardProps {
  mode: WizardMode;
  lang: 'de' | 'en';
  /** Required in settings mode (internal UUID, used by the API) */
  campaignId?: string;
  /** Public id for links back to the campaign (settings mode) */
  publicId?: string;
  initialData?: Partial<CampaignWizardFormData>;
  /** Only the owner sees the deletion step */
  canDelete?: boolean;
  /** Where Cancel leads */
  cancelHref: string;
  /** Signed-in user (settings mode): unlocks the keys for encrypted settings such as currencies */
  userId?: string;
  /** Quota overview (settings mode) */
  storage?: CampaignStorageInfo;
  /** The crowns and who can carry them (settings mode) */
  crowns?: CrownsData;
  /** Unlocked identity (create mode): the new campaign's keys are created with it */
  identity?: Identity;
  /** Members of the campaign (settings mode): the assistant step lists their agreements */
  assistantMembers?: { id: string; name: string }[];
  /** Parts with a release note the reader hasn't seen yet (modules step, plan 01, phase 3) */
  newParts?: readonly string[];
  /** localStorage key for the create draft (create mode), scoped to the user */
  draftKey?: string;
}
