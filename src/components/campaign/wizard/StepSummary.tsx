import React from 'react';
import type { CampaignWizardFormData, WizardMode } from './types';
import type { CampaignModules } from '../../../types/database.types';
import Icon from '../../base/Icon';
import Alert from '../../base/Alert';
import { CAMPAIGN_MODULE_ICONS, CAMPAIGN_MODULES } from '../../../lib/campaign/modules';

interface StepSummaryProps {
  data: CampaignWizardFormData;
  mode: WizardMode;
  onSubmit: () => void;
  isLoading: boolean;
  errorMessage: string | null;
  successMessage: string | null;
  i18n: any;
}

export const StepSummary: React.FC<StepSummaryProps> = ({ data, mode, errorMessage, successMessage, i18n }) => {
  const t = i18n.campaignWizard;

  const activeModules = (Object.keys(data.modules) as Array<keyof CampaignModules>).filter(
    (key) => data.modules[key]
  );

  return (
    <div className="space-y-5">
      {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}
      {successMessage && <Alert tone="success">{successMessage}</Alert>}

      {/* Campaign card preview */}
      <div className="rounded-xl overflow-hidden border border-line bg-surface transition-all">
        <div className="relative aspect-[21/9] w-full overflow-hidden bg-surface-sunken flex items-center justify-center">
          {data.thumbnailUrl ? (
            <img src={data.thumbnailUrl} alt={data.title} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full realm-cover-placeholder flex items-center justify-center text-4xl text-fg-faint">
              <Icon name="emblem-castle" />
            </div>
          )}
          <div className="absolute inset-0 realm-cover-shade pointer-events-none" />

          <div className="absolute bottom-3 left-4 right-4">
            <span className="inline-block text-2xs font-bold tracking-widest uppercase px-2.5 py-0.5 rounded backdrop-blur-md mb-1 bg-brand/30 text-accent border border-line-accent">
              {mode === 'create' ? t.summary.newRealmBadge : t.summary.configurationBadge}
            </span>
            <h3 className="text-lg font-serif font-bold tracking-wide truncate text-heading">
              {data.title || t.summary.untitledCampaign}
            </h3>
          </div>
        </div>

        <div className="p-4 space-y-4">
          <p className="text-xs text-fg-secondary italic line-clamp-3">
            {data.description || t.summary.noDescription}
          </p>

          <div className="flex items-center gap-2 pt-2 border-t border-line-subtle">
            <span className="text-xs text-fg-muted font-medium">{t.summary.languagesLabel}</span>
            <div className="flex flex-wrap gap-1.5">
              {data.languages.map((lang) => (
                <span
                  key={lang}
                  className="px-2 py-0.5 rounded text-2xs font-bold uppercase tracking-wider bg-brand/20 border border-line-accent text-accent"
                >
                  {lang}
                </span>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-line-subtle">
            <span className="text-xs text-fg-muted font-medium block mb-2">
              {t.summary.activeModules} ({activeModules.length}/{CAMPAIGN_MODULES.length}):
            </span>
            {activeModules.length > 0 ? (
              <div className="grid grid-cols-2 gap-2">
                {activeModules.map((modKey) => (
                  <div
                    key={modKey}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-line-accent bg-brand/15 text-heading text-xs"
                  >
                    <Icon name={CAMPAIGN_MODULE_ICONS[modKey]} className="text-accent" />
                    <span className="font-medium truncate">{t.modules[modKey].name}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-fg-faint italic">{t.summary.noModules}</p>
            )}
          </div>
        </div>
      </div>

      <p className="text-center pt-1 text-xs text-fg-muted">
        {mode === 'create' ? t.summary.readyToForge : t.summary.readyToSave}
      </p>
    </div>
  );
};
