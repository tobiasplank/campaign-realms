/**
 * How the campaign will look on the dashboard, beside every step of creating
 * it.
 */
import Artwork from '../../base/Artwork';
import { artUrl, bannerPresetOf, type BannerPreset } from '../../../lib/art';
import { cropFrameStyle } from '../../../lib/images/crop';
import { languageNames } from './BasicFields';
import { modulesSummary } from './ModuleRows';
import type { CampaignFormProps } from './types';
import '../../../styles/campaign-setup.css';

interface CampaignPreviewCardProps extends Omit<CampaignFormProps, 'update'> {
  /** The painted banner the campaign gets without a chosen picture */
  given: BannerPreset;
}

export default function CampaignPreviewCard({ data, t, given }: CampaignPreviewCardProps) {
  const url = data.thumbnail.url || artUrl(given);
  const preset = bannerPresetOf(url);
  // A cut picture shows its part, as on the dashboard
  const cut = data.thumbnail.crops?.card;
  return (
    <div className="realm-surface realm-setup-card">
      <div className="realm-setup-cover">{preset && !cut ? <Artwork id={preset} sizes="24rem" /> : <img src={url} alt="" style={cropFrameStyle(cut)} />}</div>
      <div className="space-y-1.5 px-3 pb-3">
        <p className="realm-setup-heading break-words">{data.title.trim() || t.summary.untitledCampaign}</p>
        <p className="line-clamp-4 font-serif text-base text-fg-secondary">{data.description.trim() || t.summary.noDescription}</p>
        <p className="text-xs text-fg">{languageNames(data.languages, t)}</p>
        <p className="realm-setup-hint">{modulesSummary(data.modules, t)}</p>
      </div>
    </div>
  );
}
