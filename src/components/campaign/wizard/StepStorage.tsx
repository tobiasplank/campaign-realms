/**
 * Campaign wizard step (settings mode): storage use of the campaign against
 * its quota.
 */
import MeterRow from '../../base/MeterRow';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { formatMessage } from '../../../lib/ui/format';
import { CAMPAIGN_STORAGE_MODULES, formatBytes, type CampaignStorageModule, type StorageLimits, type StorageUsage } from '../../../lib/storage/quota';
import type { IconName } from '../../base/Icon';
import type { CampaignWizardText } from './types';

export interface CampaignStorageInfo {
  usage: StorageUsage;
  limits: StorageLimits;
  /** Text bytes per area; missing when the breakdown couldn't be read */
  modules?: Record<CampaignStorageModule, number>;
}

const MODULE_ICONS: Record<CampaignStorageModule, IconName> = { chat: 'message-square', logs: 'scroll-text', content: 'book-open', other: 'database' };

interface StepStorageProps {
  storage: CampaignStorageInfo;
  lang: string;
  t: CampaignWizardText;
}

/** Read-only overview of the campaign quota (plan section 8.6) */
export default function StepStorage({ storage, lang, t }: StepStorageProps) {
  const s = t.storage;
  const value = (used: number, limit: number) =>
    formatMessage(s.value, { used: formatBytes(used, lang), limit: formatBytes(limit, lang) });

  return (
    <div className="space-y-6">
      <WizardStepHeader title={s.title} description={s.description} />
      <div className="space-y-4">
        <MeterRow
          icon="scroll-text"
          label={s.text}
          current={storage.usage.textBytes}
          total={storage.limits.textBytes}
          valueLabel={value(storage.usage.textBytes, storage.limits.textBytes)}
        />
        {storage.modules && (
          <section aria-label={s.modulesTitle} className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-3 pl-4">
            <p className="text-xs font-semibold text-fg-secondary">{s.modulesTitle}</p>
            {CAMPAIGN_STORAGE_MODULES.map((module) => (
              <MeterRow
                key={module}
                icon={MODULE_ICONS[module]}
                label={s.modules[module]}
                current={storage.modules?.[module] ?? 0}
                total={storage.limits.textBytes}
                valueLabel={formatBytes(storage.modules?.[module] ?? 0, lang)}
              />
            ))}
            <p className="text-2xs text-fg-muted">{s.modulesNote}</p>
          </section>
        )}
        <MeterRow
          icon="image"
          label={s.media}
          tone="gold"
          current={storage.usage.mediaBytes}
          total={storage.limits.mediaBytes}
          valueLabel={value(storage.usage.mediaBytes, storage.limits.mediaBytes)}
        />
        {storage.usage.mapBytes > 0 && (
          <MeterRow
            icon="map"
            label={s.maps}
            tone="gold"
            current={storage.usage.mapBytes}
            total={storage.limits.mapBytes}
            valueLabel={value(storage.usage.mapBytes, storage.limits.mapBytes)}
          />
        )}
      </div>
      <p className="text-xs text-fg-muted">{s.note}</p>
    </div>
  );
}
