/**
 * The campaign's own picture behind the top of a page (redesign, stage 10 of
 * plan documentation/20261230_plan_redesign_foundation.md): its cover,
 * otherwise its painted banner. Without either it draws nothing.
 */
import HeadPicture from '../../base/HeadPicture';
import type { BannerPreset } from '../../../lib/art';

export default function CampaignHeadPicture({ cover, banner, at }: { cover: string | null; banner: BannerPreset | null; /** The middle of the chosen part, in percent */ at?: { x: number; y: number } }) {
  if (cover) {
    return (
      <div className="realm-head-picture" data-head-picture aria-hidden="true">
        <img src={cover} alt="" style={at && { objectPosition: `${at.x}% ${at.y}%` }} />
      </div>
    );
  }
  return banner ? <HeadPicture id={banner} /> : null;
}
