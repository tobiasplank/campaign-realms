/** The round picture of a figure (plan 20261227_plan_map_figures.md, section 2): the portrait, the painted one of its species, or a symbol. Fills its frame. */
import { PictureOrIcon } from '../../base/EntityAvatar';
import type { IconName } from '../../base/Icon';
import { usePortraitUrl } from '../../character/usePortraitUrl';
import { portraitArt } from '../../../lib/art';
import { artPicturePath } from '../../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../../lib/srd/useSrdPicture';
import type { TokenKind } from '../../../lib/maps/figures/token';
import type { Face } from './useFaces';

const ICONS: Record<TokenKind, IconName> = { character: 'emblem-character', npc: 'emblem-silhouette', marker: 'map-pin', unknown: 'emblem-silhouette' };

export default function FigureFace({ kind, face }: { kind: TokenKind; face: Pick<Face, 'portrait' | 'art'> | null }) {
  const portrait = face?.portrait ?? null;
  const url = usePortraitUrl(portrait);
  const painted = portrait ? null : portraitArt(face?.art);
  const paintedUrl = useSrdPicture('art', painted && artPicturePath(painted));
  return (
    <span className="realm-figure-face" data-kind={kind} aria-hidden="true">
      <PictureOrIcon src={url ?? paintedUrl} crop={url ? portrait?.crop : null} icon={ICONS[kind]} iconClassName="realm-figure-face__icon" />
    </span>
  );
}
