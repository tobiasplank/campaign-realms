import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignModules } from '../../../types/database.types';
import type { ImageUploadValue } from '../../base/ImageUploadField';
import type { TranslationDictionary } from '../../../i18n/en';
import type { MessageRetention } from '../../../lib/campaign/messages';
import type { CampaignStorageInfo } from './StepStorage';

export interface CampaignWizardFormData {
  title: string;
  description: string;
  languages: string[];
  thumbnail: ImageUploadValue;
  modules: CampaignModules;
  retention: MessageRetention;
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
  /** Quota overview (settings mode) */
  storage?: CampaignStorageInfo;
  /** Unlocked identity (create mode): the new campaign's keys are created with it */
  identity?: Identity;
}
