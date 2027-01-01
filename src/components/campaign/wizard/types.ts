/**
 * Data and props shared by creating a campaign and its settings.
 */
import type { SupplyRules } from '../../../lib/campaign/supplyRules';
import type { CampaignModules } from '../../../types/database.types';
import type { TranslationDictionary } from '../../../i18n/en';
import type { CampaignCrops } from '../../../lib/images/campaignCrops';
import type { MessageRetention } from '../../../lib/campaign/messages';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import type { ApprovalMode } from '../../../lib/campaign/approvalMode';
import type { UnitChoice } from '../../../lib/campaign/units';
import type { EncounterOptions } from '../../../lib/encounters/settings';
import type { JournalModuleSettings } from '../../../lib/journal/entry';

/** The campaign's picture: only ever an address of the server, never a local blob */
export interface CampaignPictureValue {
  url: string;
  /** Visible part per use, as fractions of the uploaded image */
  crops?: CampaignCrops;
}

export interface CampaignFormData {
  title: string;
  description: string;
  languages: string[];
  thumbnail: CampaignPictureValue;
  modules: CampaignModules;
  retention: MessageRetention;
  /** Retention of the campaign log */
  logRetention: MessageRetention;
  rules: CampaignCharacterRules;
  /** Unit system of the campaign's displays (module_settings.units) */
  units: UnitChoice;
  /** Players change prepared spells only after a rest (module_settings.spellChanges) */
  spellsAfterRest: boolean;
  /** Whether ammunition and provisions are used up (module_settings.suppliesOff) */
  supplies: SupplyRules;
  /** When characters wait for a DM role's approval (module_settings.approval) */
  approval: ApprovalMode;
  /** Reaction time and fight history of the encounters module (module_settings.encounters, P8.3) */
  encounters: EncounterOptions;
  /** Who writes party entries of the journal module (module_settings.journal) */
  journal: JournalModuleSettings;
}

/** Translations of the campaign wizard section */
export type CampaignWizardText = TranslationDictionary['campaignWizard'];

/** Props shared by all parts of the form */
export interface CampaignFormProps {
  data: CampaignFormData;
  update: (patch: Partial<CampaignFormData>) => void;
  t: CampaignWizardText;
}
