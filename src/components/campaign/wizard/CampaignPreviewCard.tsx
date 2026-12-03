/**
 * CampaignPreviewCard: how the campaign will look, shown in the wizard's
 * preview column on every step and inside the summary step.
 */
import Icon from '../../base/Icon';
import { CAMPAIGN_MODULES } from '../../../lib/campaign/modules';
import type { CampaignWizardFormData, CampaignWizardText, WizardMode } from './types';

interface CampaignPreviewCardProps {
  data: CampaignWizardFormData;
  mode: WizardMode;
  t: CampaignWizardText;
  /** Compact: cover, title and languages only (preview column) */
  compact?: boolean;
}

export default function CampaignPreviewCard({ data, mode, t, compact = false }: CampaignPreviewCardProps) {
  const activeModules = CAMPAIGN_MODULES.filter(({ id }) => data.modules[id]);
  const title = data.title.trim() || t.summary.untitledCampaign;

  return (
    <div className="rounded-xl overflow-hidden border border-line bg-surface">
      <div
        className={`relative ${compact ? 'aspect-video' : 'aspect-[21/9]'} w-full overflow-hidden bg-surface-sunken flex items-center justify-center`}
      >
        {data.thumbnail.url ? (
          <img src={data.thumbnail.url} alt="" className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full realm-cover-placeholder flex items-start justify-start p-3 text-4xl text-fg-faint">
            <Icon name="emblem-castle" />
          </div>
        )}
        <div className="absolute inset-0 realm-cover-shade pointer-events-none" />
        <div className="absolute bottom-3 left-4 right-4">
          <span className="inline-block max-w-full truncate align-bottom text-2xs font-bold tracking-widest uppercase px-2.5 py-0.5 rounded mb-1 bg-brand/30 text-accent border border-line-accent">
            {mode === 'create' ? t.summary.newRealmBadge : t.summary.configurationBadge}
          </span>
          <h3 className="text-lg font-serif font-bold truncate text-heading">{title}</h3>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {!compact && (
          <p className="text-xs text-fg-secondary italic line-clamp-3">{data.description || t.summary.noDescription}</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-fg-muted font-medium">{t.summary.languagesLabel}</span>
          {data.languages.map((lang) => (
            <span
              key={lang}
              className="px-2 py-0.5 rounded text-2xs font-bold uppercase tracking-wider bg-brand/20 border border-line-accent text-accent"
            >
              {lang}
            </span>
          ))}
        </div>

        <div className="pt-2 border-t border-line-subtle">
          <span className="text-xs text-fg-muted font-medium block mb-2">
            {t.summary.activeModules} ({activeModules.length}/{CAMPAIGN_MODULES.length})
          </span>
          {activeModules.length > 0 ? (
            <div className={compact ? 'flex flex-col gap-1.5' : 'grid grid-cols-1 sm:grid-cols-2 gap-2'}>
              {activeModules.map(({ id, icon }) => (
                <div
                  key={id}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-line-accent bg-brand/15 text-heading text-xs"
                >
                  <Icon name={icon} className="text-accent" />
                  <span className="font-medium truncate">{t.modules[id].name}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-fg-faint italic">{t.summary.noModules}</p>
          )}
        </div>
      </div>
    </div>
  );
}
