/** The round picture of a figure (plan 20261227_plan_map_figures.md, section 2): the portrait, the painted one of its species, or a symbol. Fills its frame. */
import { PictureOrIcon } from '../../base/EntityAvatar';
import type { IconName } from '../../base/Icon';
import { usePortraitUrl } from '../../character/usePortraitUrl';
import { isArtId, portraitArt } from '../../../lib/art';
import type { CombatantImage } from '../../../lib/encounters/events';
import { artPicturePath } from '../../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../../lib/srd/useSrdPicture';
import type { TokenKind } from '../../../lib/maps/figures/token';
import type { Face } from './useFaces';

const ICONS: Record<TokenKind, IconName> = { character: 'emblem-character', npc: 'emblem-silhouette', marker: 'map-pin', fighter: 'paw-print', unknown: 'emblem-silhouette' };

interface FigureFaceProps {
  kind: TokenKind;
  face: Pick<Face, 'portrait' | 'art'> | null;
  /** The picture of an opponent in the fight */
  image?: CombatantImage | null;
  /** Players don't know who it is, so the symbol says nothing of its kind */
  hidden?: boolean;
}

export default function FigureFace({ kind, face, image, hidden }: FigureFaceProps) {
  const portrait = face?.portrait ?? (image && 'portrait' in image ? image.portrait : null);
  const url = usePortraitUrl(portrait);
  const painted = portrait ? null : image && 'art' in image && isArtId(image.art) ? image.art : portraitArt(face?.art);
  const monster = image && 'srd' in image ? image : null;
  const monsterUrl = useSrdPicture(kind === 'fighter' ? 'monster' : null, monster?.srd);
  const paintedUrl = useSrdPicture('art', painted && artPicturePath(painted));
  return (
    <span className="realm-figure-face" data-kind={kind} aria-hidden="true">
      <PictureOrIcon src={url ?? monsterUrl ?? paintedUrl} crop={url ? portrait?.crop : monsterUrl ? monster?.crop : null} icon={hidden ? ICONS.unknown : ICONS[kind]} iconClassName="realm-figure-face__icon" />
    </span>
  );
}
