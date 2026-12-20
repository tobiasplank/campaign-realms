/**
 * Campaign wizard step: choose the campaign modules (campaigns.modules).
 * Options of single modules are sub steps below it (StepEncounterOptions).
 */
import OptionCard from '../../base/OptionCard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { AVAILABLE_CAMPAIGN_MODULES } from '../../../lib/campaign/modules';
import type { CampaignModules } from '../../../types/database.types';
import type { CampaignStepProps } from './types';

export default function StepModules({ data, update, t }: CampaignStepProps) {
  const toggleModule = (key: keyof CampaignModules) =>
    update({ modules: { ...data.modules, [key]: !data.modules[key] } });

  return (
    <div>
      <WizardStepHeader title={t.modules.title} description={t.modules.subtitle} />

      <div role="group" aria-label={t.modules.groupLabel} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {AVAILABLE_CAMPAIGN_MODULES.map(({ id: key, icon }) => {
          const enabled = Boolean(data.modules[key]);
          return (
            <OptionCard
              key={key}
              role="checkbox"
              checked={enabled}
              onSelect={() => toggleModule(key)}
              title={t.modules[key].name}
              description={t.modules[key].desc}
              icon={icon}
              activeLabel={t.modules.active}
            />
          );
        })}
      </div>
    </div>
  );
}
