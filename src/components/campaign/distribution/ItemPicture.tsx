/**
 * Small picture of an item in the distribution, found as in the inventory:
 * the picture of its rules entry, else the symbol of its kind.
 */
import ItemSymbol from '../../character/sheet/ItemSymbol';
import { KIND_ICONS } from '../../character/sheet/itemIcons';
import { cardKind } from '../../../lib/items/cards';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { entryImage } from '../../../lib/srd/entryImage';
import '../../../styles/campaign.css';

export default function ItemPicture({ itemRef, content }: { itemRef: string | null; content: RulesContent }) {
  const entry = itemRef ? content.get('item', itemRef) : null;
  return <ItemSymbol image={entryImage(entry)} icon={KIND_ICONS[itemRef ? cardKind(itemRef, entry?.data) : 'text']} className="realm-text-item-icon" />;
}
