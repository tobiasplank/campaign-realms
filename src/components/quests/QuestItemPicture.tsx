/** The picture of an item in a quest, or the sign of its kind (plan 07, phase 3b) */
import type { QuestContext } from './QuestsApp';
import { KIND_ICONS } from '../character/sheet/itemIcons';
import ItemPicture from '../shops/ItemPicture';
import { cardKind } from '../../lib/items/cards';
import { entryImage } from '../../lib/srd/entryImage';

export default function QuestItemPicture({ itemRef, context }: { itemRef: string; context: QuestContext }) {
  const entry = context.content.get('item', itemRef);
  return <ItemPicture look={{ image: entryImage(entry), icon: KIND_ICONS[cardKind(itemRef, entry?.data)] }} />;
}
