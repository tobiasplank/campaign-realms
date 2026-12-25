/** What the tile of an option card shows (optionPictures.tsx): the entry's picture, or an icon without one */
import { PictureOrIcon } from '../../base/EntityAvatar';
import type { IconName } from '../../base/Icon';
import { entryImage } from '../../../lib/srd/entryImage';
import { askForPictures, useSrdPicture } from '../../../lib/srd/useSrdPicture';

export { askForPictures };

export default function OptionPicture({ entry, icon }: { entry: { image?: unknown } | null; icon: IconName }) {
  const image = entryImage(entry);
  const src = useSrdPicture('option', image?.path);
  return <PictureOrIcon src={src} crop={image?.crops?.avatar} icon={icon} />;
}
