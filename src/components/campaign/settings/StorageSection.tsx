/**
 * Campaign settings, "Storage": how full the campaign's storage is (plan
 * section 8.6) and how long chat, rolls and the log are kept.
 */
import ProgressBar from '../../base/ProgressBar';
import { formatMessage } from '../../../lib/ui/format';
import { CAMPAIGN_STORAGE_MODULES, formatBytes, storageNotice, type CampaignStorageModule, type StorageLimits, type StorageUsage } from '../../../lib/storage/quota';
import Folds from '../wizard/Folds';
import RetentionFields from '../wizard/RetentionFields';
import type { CampaignFormProps } from '../wizard/types';
import '../../../styles/campaign-setup.css';

export interface CampaignStorageInfo {
  usage: StorageUsage;
  limits: StorageLimits;
  modules: Record<CampaignStorageModule, number>;
}

interface StorageSectionProps extends CampaignFormProps {
  /** Missing: it could not be read */
  storage?: CampaignStorageInfo;
  lang: string;
}

export default function StorageSection({ storage, lang, data, update, t }: StorageSectionProps) {
  const s = t.storage;
  const areas = storage
    ? [
        { key: 'text', label: s.text, used: storage.usage.textBytes, limit: storage.limits.textBytes },
        { key: 'media', label: s.media, used: storage.usage.mediaBytes, limit: storage.limits.mediaBytes },
        ...(storage.usage.mapBytes > 0 ? [{ key: 'maps', label: s.maps, used: storage.usage.mapBytes, limit: storage.limits.mapBytes }] : []),
      ].map((area) => ({ ...area, notice: storageNotice(area.used, area.limit, true) }))
    : [];

  return (
    <div className="realm-setup-halves">
      <section className="space-y-3" aria-labelledby="storage-used">
        <h2 id="storage-used" className="realm-setup-heading">{s.title}</h2>
        {storage ? (
          <>
            <div className="realm-surface realm-setup-rows">
              {areas.map(({ key, label, used, limit, notice }) => (
                <div key={key} className="realm-setup-meter" data-near={notice ? '' : undefined}>
                  <span className="realm-setup-label">{label}</span>
                  <span className="realm-setup-hint">{formatMessage(s.value, { used: formatBytes(used, lang), limit: formatBytes(limit, lang) })}</span>
                  <ProgressBar value={used} max={limit} label={label} valueText={formatMessage(s.value, { used: formatBytes(used, lang), limit: formatBytes(limit, lang) })} />
                </div>
              ))}
            </div>
            <p className="realm-setup-note">
              {areas.map(({ key, label, notice }) => notice && (
                <strong key={key} className="text-fg">{formatMessage(notice.percent >= 100 ? s.full : s.near, { area: label })} </strong>
              ))}
              {s.note}
            </p>
            <p className="realm-setup-note">{s.characters}</p>
            <Folds
              folds={[
                {
                  key: 'areas',
                  title: s.modulesTitle,
                  content: (
                    <dl className="realm-surface realm-setup-rows">
                      {CAMPAIGN_STORAGE_MODULES.map((module) => (
                        <div key={module} className="realm-setup-row">
                          <dt className="text-xs text-fg-secondary">{s.modules[module]}</dt>
                          <dd className="text-xs text-fg">{formatBytes(storage.modules[module], lang)}</dd>
                        </div>
                      ))}
                    </dl>
                  ),
                },
              ]}
            />
          </>
        ) : (
          <p className="realm-setup-note">{s.unread}</p>
        )}
      </section>
      <section aria-labelledby="storage-keep">
        <h2 id="storage-keep" className="sr-only">{t.steps.keep}</h2>
        <RetentionFields data={data} update={update} t={t} />
      </section>
    </div>
  );
}
