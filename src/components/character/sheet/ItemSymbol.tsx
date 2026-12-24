/**
 * ItemSymbol: the picture a platform admin gave an SRD item, or the icon of
 * its kind (plan 20261221_plan_next_stage/06_text_items.md). Fills the frame
 * of the view around it; the name always stands beside it.
 */
import type { SrdImage } from '../../../lib/srd/overrides';
import { useSrdPicture } from '../../../lib/srd/useSrdPicture';
import { PictureOrIcon } from '../../base/EntityAvatar';
import type { IconName } from '../../base/Icon';
import '../../../styles/sheet.css';

interface ItemSymbolProps {
  /** From `entryImage` */
  image: SrdImage | null | undefined;
  icon: IconName;
  /** Class of the frame */
  className: string;
  iconClassName?: string;
}

export default function ItemSymbol({ image, icon, className, iconClassName }: ItemSymbolProps) {
  return (
    <span className={`realm-item-symbol ${className}`} aria-hidden="true">
      <PictureOrIcon src={useSrdPicture('item', image?.path)} crop={image?.crops?.avatar} icon={icon} iconClassName={iconClassName} />
    </span>
  );
}
