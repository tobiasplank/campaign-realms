/** What the tile of an option shows (optionPictures.tsx): the entry's picture, or an icon without one */
import { PictureOrIcon } from '../../base/EntityAvatar';
import type { IconName } from '../../base/Icon';
import { entryImage } from '../../../lib/srd/entryImage';
import { askForPictures, useSrdPicture } from '../../../lib/srd/useSrdPicture';

export { askForPictures };

export default function OptionPicture({ entry, icon, pack = 'option' }: { entry: { image?: unknown } | null; icon: IconName; pack?: 'option' | 'item' | 'spell' }) {
  const image = entryImage(entry);
  const src = useSrdPicture(pack, image?.path);
  return <PictureOrIcon src={src} crop={image?.crops?.avatar} icon={icon} />;
}
