/**
 * How the campaign will look on the dashboard, beside every step of creating
 * it.
 */
import Artwork from '../../base/Artwork';
import { bannerPresetOf } from '../../../lib/art';
import { cropFrameStyle } from '../../../lib/images/crop';
import { languageNames } from './BasicFields';
import { modulesSummary } from './ModuleRows';
import type { CampaignFormProps } from './types';
import '../../../styles/campaign-setup.css';

export default function CampaignPreviewCard({ data, t }: Omit<CampaignFormProps, 'update'>) {
  const preset = bannerPresetOf(data.thumbnail.url);
  // A cut picture shows its part, as on the dashboard
  const cut = data.thumbnail.crops?.card;
  return (
    <div className="realm-surface realm-setup-card">
      {data.thumbnail.url && (
        <div className="realm-setup-cover">{preset && !cut ? <Artwork id={preset} sizes="20rem" /> : <img src={data.thumbnail.url} alt="" style={cropFrameStyle(cut)} />}</div>
      )}
      <div className="space-y-1.5 px-3 pb-3">
        <p className="realm-setup-heading break-words">{data.title.trim() || t.summary.untitledCampaign}</p>
        <p className="line-clamp-4 font-serif text-base text-fg-secondary">{data.description.trim() || t.summary.noDescription}</p>
        <p className="text-xs text-fg">{languageNames(data.languages, t)}</p>
        <p className="realm-setup-hint">{modulesSummary(data.modules, t)}</p>
      </div>
    </div>
  );
}
