import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import CampaignPreviewCard from './CampaignPreviewCard';
import type { CampaignStepProps, WizardMode } from './types';

interface StepSummaryProps extends Omit<CampaignStepProps, 'update'> {
  mode: WizardMode;
}

export default function StepSummary({ data, mode, t }: StepSummaryProps) {
  return (
    <div className="space-y-5">
      <WizardStepHeader title={t.summary.title} description={t.summary.description} />
      <CampaignPreviewCard data={data} mode={mode} t={t} />
      <p className="text-center text-xs text-fg-muted">
        {mode === 'create' ? t.summary.readyToForge : t.summary.readyToSave}
      </p>
    </div>
  );
}
