/**
 * The picture of an invite (plan 20261221_plan_next_stage/02_interface_polish.md,
 * phase 1): the campaign's cover, otherwise the painted banner members see
 * inside the campaign. Shared by the invite page and the preview in the
 * invite dialog; fills a relative 16:9 box.
 */
import Artwork from '../../base/Artwork';
import Icon from '../../base/Icon';
import type { BannerPreset } from '../../../lib/art';
import { cropStyle, type ImageCrop } from '../../../lib/images/crop';
import '../../../styles/play.css';
import '../../../styles/campaign.css';

export interface InviteCoverData {
  /** Proxied cover URL, null without a cover */
  src: string | null;
  crop?: ImageCrop | null;
  /** The campaign's painted banner (`campaignBanner`) */
  banner: BannerPreset | null;
}

interface Props extends InviteCoverData {
  alt: string;
  sizes?: string;
  eager?: boolean;
}

export default function InviteCover({ src, crop, banner, alt, sizes = '28rem', eager = false }: Props) {
  if (src) return <img src={src} alt={alt} className="h-full w-full object-cover" style={cropStyle(crop)} />;
  if (banner) return <Artwork id={banner} sizes={sizes} eager={eager} className="realm-campaign-fallback" />;
  return (
    <div className="realm-cover-placeholder flex h-full w-full items-center justify-center text-fg-faint">
      <Icon name="emblem-castle" size="3rem" />
    </div>
  );
}
