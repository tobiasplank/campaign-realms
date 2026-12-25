/**
 * A painted portrait or creature type (src/lib/art) from the packs, an icon
 * until it is there and while pictures are off. Never an address of its own:
 * that would tell the server which species a character has or what someone
 * fights ([SEC-1]). Paintings that say nothing about content use Artwork.
 */
import { artPicturePath } from '../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../lib/srd/useSrdPicture';
import type { ArtId } from '../../lib/art';
import { PictureOrIcon } from './EntityAvatar';
import type { IconName } from './Icon';

export default function ArtPicture({ id, icon = 'user' }: { id: ArtId; icon?: IconName }) {
  return (
    <span className="realm-art realm-option-picture">
      <PictureOrIcon src={useSrdPicture('art', artPicturePath(id))} icon={icon} />
    </span>
  );
}
