/**
 * Settings step of the campaign wizard (feedback 2.1): character rules and
 * message retention on one page instead of two separate steps.
 */
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import StepMessages from './StepMessages';
import StepRules from './StepRules';
import type { CampaignStepProps } from './types';

export default function StepSettings(props: CampaignStepProps) {
  return (
    <div>
      <WizardStepHeader title={props.t.settingsStep.title} description={props.t.settingsStep.description} />
      <StepRules {...props} />
      <hr className="my-8 border-line-subtle" />
      <StepMessages {...props} />
    </div>
  );
}
