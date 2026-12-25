/**
 * The portrait of a character or named person as every page shows it. A file of
 * its own, so sheets and lists don't load the wizard's upload and crop tools.
 */
import Icon from '../base/Icon';
import { portraitArt } from '../../lib/art';
import { cropStyle } from '../../lib/images/crop';
import { artPicturePath } from '../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../lib/srd/useSrdPicture';
import type { PortraitRef } from '../../lib/rules/srd521/parse';
import { usePortraitUrl } from './usePortraitUrl';
// Pages with portraits open sheets later; named here, the build packs both styles into one smaller file
import '../../styles/sheet.css';

/**
 * Shows a decrypted portrait in its chosen square (phase F8); without an own
 * portrait the card's painted species portrait (`art`, plan 20261220 phase 8)
 */
export default function PortraitImage({ portrait, art, alt, className, tall = false }: { portrait: PortraitRef | null; art?: string | null; alt: string; className?: string; tall?: boolean }) {
  const url = usePortraitUrl(portrait);
  const painted = portrait ? null : portraitArt(art);
  const paintedUrl = useSrdPicture('art', painted && artPicturePath(painted));
  // The upright portrait (paper doll) uses its own crop when set
  const crop = tall ? (portrait?.cropTall ?? null) : portrait?.crop;
  let picture = <Icon name="emblem-character" size={40} className="text-fg-faint" />;
  if (url) picture = <img src={url} alt={alt} className="w-full h-full object-cover" style={cropStyle(crop)} />;
  else if (paintedUrl) picture = <img src={paintedUrl} alt={alt} className="w-full h-full object-cover" />;
  return (
    <span className={`flex items-center justify-center overflow-hidden rounded-xl border border-line bg-surface-sunken ${className ?? 'w-24 h-24'}`}>
      {picture}
    </span>
  );
}
