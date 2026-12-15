/**
 * Campaign wizard step: summary of all choices before saving.
 */
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import CampaignPreviewCard from './CampaignPreviewCard';
import { formatMessage } from '../../../lib/ui/format';
import type { CampaignStepProps, WizardMode } from './types';

interface StepSummaryProps extends Omit<CampaignStepProps, 'update'> {
  mode: WizardMode;
}

export default function StepSummary({ data, mode, t }: StepSummaryProps) {
  return (
    <div className="space-y-5">
      <WizardStepHeader title={t.summary.title} description={t.summary.description} />
      <CampaignPreviewCard data={data} mode={mode} t={t} />
      <p className="text-xs text-fg-secondary">
        {formatMessage(t.rules.summary, {
          methods: data.rules.abilityMethods.map((method) => t.rules.methods[method]).join(', '),
          level: data.rules.maxStartingLevel,
          homebrew: data.rules.homebrew ? t.rules.homebrewOn : t.rules.homebrewOff,
          multiclass: data.rules.multiclass ? t.rules.homebrewOn : t.rules.homebrewOff,
          advancement: t.rules.advancement[data.rules.advancement],
        })}
      </p>
      <p className="text-center text-xs text-fg-muted">
        {mode === 'create' ? t.summary.readyToForge : t.summary.readyToSave}
      </p>
    </div>
  );
}
