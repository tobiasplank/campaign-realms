/** Rarity of a magic item under its name in the details, in the color of its card; nothing for mundane items */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/vocabulary';
import '../../../styles/sheet.css';
import type { CardRarity } from '../../../lib/items/cards';

export default function RarityName({ rarity, dictionary }: { rarity: CardRarity; dictionary: TranslationDictionary }) {
  if (rarity === 'mundane') return null;
  return (
    <p className="realm-rarity-name" data-rarity={rarity}>
      {dictionary.vocabulary.rarities[rarity]}
    </p>
  );
}
