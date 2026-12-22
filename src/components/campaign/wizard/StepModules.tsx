/**
 * Campaign wizard step: choose the campaign modules (campaigns.modules).
 * Options of single modules are sub steps below it (StepEncounterOptions).
 */
import OptionCard from '../../base/OptionCard';
import Tag from '../../base/Tag';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { AVAILABLE_CAMPAIGN_MODULES } from '../../../lib/campaign/modules';
import { formatMessage } from '../../../lib/ui/format';
import { partVersions } from '../../../lib/versions/current';
import { versionNumber } from '../../../lib/versions/display';
import { MODULE_PARTS } from '../../../lib/versions/parts';
import type { CampaignModules } from '../../../types/database.types';
import type { CampaignStepProps } from './types';

export default function StepModules({ data, update, t, newParts }: CampaignStepProps & { newParts: readonly string[] }) {
  const toggleModule = (key: keyof CampaignModules) =>
    update({ modules: { ...data.modules, [key]: !data.modules[key] } });

  const versions = partVersions();

  return (
    <div>
      <WizardStepHeader title={t.modules.title} description={t.modules.subtitle} />

      <div role="group" aria-label={t.modules.groupLabel} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {AVAILABLE_CAMPAIGN_MODULES.map(({ id: key, icon }) => {
          const part = MODULE_PARTS[key];
          const version = part && versions[part];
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
            >
              {version && (
                <span className="flex flex-wrap items-center gap-2 text-2xs text-fg-muted">
                  {formatMessage(t.modules.version, { version: versionNumber(version) })}
                  {part && newParts.includes(part) && <Tag variant="gold">{t.modules.newForYou}</Tag>}
                </span>
              )}
            </OptionCard>
          );
        })}
      </div>
    </div>
  );
}
