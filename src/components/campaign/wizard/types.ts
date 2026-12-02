import type { CampaignModules } from '../../../types/database.types';

export interface CampaignWizardFormData {
  title: string;
  description: string;
  languages: string[];
  thumbnailUrl: string;
  thumbnailFile?: File | null;
  thumbnailStats?: {
    originalSize: number;
    compressedSize: number;
    ratio: number;
  } | null;
  modules: CampaignModules;
}

export type WizardMode = 'create' | 'settings';

export interface CampaignWizardProps {
  mode?: WizardMode;
  campaignId?: string;
  initialData?: Partial<CampaignWizardFormData>;
  isOpen?: boolean;
  onClose?: () => void;
  onSuccess?: (campaign: any) => void;
  lang?: 'de' | 'en';
  userRole?: string;
}
