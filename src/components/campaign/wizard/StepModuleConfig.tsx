import { useState } from 'react';
import Icon from '../../base/Icon';
import Button from '../../base/Button';
import Toggle from '../../base/Toggle';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { CAMPAIGN_MODULE_ICONS } from '../../../lib/campaign/modules';
import type { CampaignModules } from '../../../types/database.types';
import type { CampaignStepProps } from './types';

interface StepModuleConfigProps extends CampaignStepProps {
  moduleKey: keyof CampaignModules;
  onBackToModules: () => void;
}

const PREVIEW_SETTINGS = ['setting1', 'setting2', 'setting3'] as const;
type PreviewSetting = (typeof PREVIEW_SETTINGS)[number];

/**
 * Configuration page of one module. The settings are a preview of the
 * defaults; they are not stored yet (the modules are still in development).
 */
export default function StepModuleConfig({ moduleKey, data, update, t, onBackToModules }: StepModuleConfigProps) {
  const cfg = t.moduleConfig;
  const texts = cfg[moduleKey];
  const [preview, setPreview] = useState<Record<PreviewSetting, boolean>>({
    setting1: true,
    setting2: true,
    setting3: true,
  });

  const disableModule = () => {
    update({ modules: { ...data.modules, [moduleKey]: false } });
    onBackToModules();
  };

  return (
    <div className="space-y-6">
      <WizardStepHeader
        title={t.modules[moduleKey].name}
        description={t.modules[moduleKey].desc}
        badge={
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-2xs font-bold uppercase tracking-wider bg-warning-surface border border-warning-line text-warning">
            <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" aria-hidden="true" />
            {cfg.wipBadge}
          </span>
        }
      >
        <Button variant="secondary" size="sm" icon="arrow-left" onClick={onBackToModules}>
          {cfg.backToOverview}
        </Button>
      </WizardStepHeader>

      <div className="p-4 rounded-xl border border-line-accent bg-surface flex items-start gap-3.5">
        <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-brand/15 border border-line-strong text-accent">
          <Icon name={CAMPAIGN_MODULE_ICONS[moduleKey]} size={16} />
        </span>
        <div className="text-xs space-y-1">
          <p className="font-semibold text-fg">{cfg.statusActive}</p>
          <p className="text-fg-muted leading-relaxed">{cfg.wipNotice}</p>
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-fg-muted">{cfg.settingsPreview}</h4>
          <span className="text-2xs text-fg-faint font-medium">{cfg.defaultConfiguration}</span>
        </div>

        <div className="space-y-2.5">
          {PREVIEW_SETTINGS.map((setting) => (
            <div key={setting} className="p-3.5 rounded-xl border border-line-subtle bg-surface">
              <Toggle
                checked={preview[setting]}
                onChange={(checked) => setPreview((prev) => ({ ...prev, [setting]: checked }))}
                label={texts[`${setting}Title`]}
                description={texts[`${setting}Desc`]}
              />
            </div>
          ))}
        </div>
      </section>

      <div className="pt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-fg-muted border-t border-line-subtle">
        <span>{cfg.disablePrompt}</span>
        <Button variant="danger" size="sm" icon="ban" onClick={disableModule}>
          {cfg.disableModule}
        </Button>
      </div>
    </div>
  );
}
