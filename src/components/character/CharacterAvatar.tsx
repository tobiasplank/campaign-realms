/**
 * The small round picture of a character or NPC in a list: the uploaded
 * portrait with its square crop, else the painted species portrait, else a
 * quiet symbol (plan 20261221_plan_next_stage/04, FB-18).
 */
import EntityAvatar, { type EntityAvatarSize } from '../base/EntityAvatar';
import { usePortraitUrl } from './usePortraitUrl';
import { portraitArt } from '../../lib/art';
import { artPicturePath } from '../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../lib/srd/useSrdPicture';
import type { PortraitRef } from '../../lib/rules/srd521/parse';

export default function CharacterAvatar({ portrait, art, size = 'md' }: { portrait: PortraitRef | null; art?: string; size?: EntityAvatarSize }) {
  const url = usePortraitUrl(portrait);
  const painted = portrait ? null : portraitArt(art);
  const paintedUrl = useSrdPicture('art', painted && artPicturePath(painted));
  return <EntityAvatar src={url ?? paintedUrl} crop={url ? portrait?.crop : null} size={size} />;
}
