import Button from '../../base/Button';
import OptionCard from '../../base/OptionCard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { CAMPAIGN_MODULES } from '../../../lib/campaign/modules';
import type { CampaignModules } from '../../../types/database.types';
import type { CampaignStepProps } from './types';

interface StepModulesProps extends CampaignStepProps {
  onConfigureModule: (moduleKey: keyof CampaignModules) => void;
}

export default function StepModules({ data, update, t, onConfigureModule }: StepModulesProps) {
  const toggleModule = (key: keyof CampaignModules) =>
    update({ modules: { ...data.modules, [key]: !data.modules[key] } });

  return (
    <div>
      <WizardStepHeader title={t.modules.title} description={t.modules.subtitle} />

      <div role="group" aria-label={t.modules.groupLabel} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {CAMPAIGN_MODULES.map(({ id: key, icon }) => {
          const enabled = Boolean(data.modules[key]);
          return (
            <div key={key} className="flex flex-col gap-2">
              <OptionCard
                role="checkbox"
                checked={enabled}
                onSelect={() => toggleModule(key)}
                title={t.modules[key].name}
                description={t.modules[key].desc}
                icon={icon}
                activeLabel={t.modules.active}
                className="flex-1"
              />
              {enabled && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon="settings"
                  className="self-end"
                  onClick={() => onConfigureModule(key)}
                >
                  {t.modules.viewSettings}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
