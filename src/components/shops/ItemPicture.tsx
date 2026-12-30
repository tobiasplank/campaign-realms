/** The picture of a ware beside its name, or the sign of its kind (redesign of the shops) */
import { PictureOrIcon } from '../base/EntityAvatar';
import { useSrdPicture } from '../../lib/srd/useSrdPicture';
import type { ItemLook } from './context';
import '../../styles/shops.css';

export default function ItemPicture({ look }: { look: ItemLook }) {
  return (
    <span className="realm-picture-rows__picture realm-shop-item" aria-hidden="true">
      <PictureOrIcon src={useSrdPicture('item', look.image?.path)} crop={look.image?.crops?.avatar} icon={look.icon} />
    </span>
  );
}
