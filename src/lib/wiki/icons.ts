/** The sign of a wiki entry where it has no picture: that of the world register, and one for each kind only the wiki knows */
import type { IconName } from '../icons/registry.generated';
import { worldIcon } from '../world';
import type { WikiPayload } from './entry';

const OWN: Partial<Record<WikiPayload['type'], IconName>> = {
  item: 'package',
  event: 'calendar',
  lore: 'book-open',
  monster: 'skull',
  spell: 'wand',
  people: 'users',
  deity: 'sun',
  history: 'scroll-text',
  custom: 'book-open',
};

export const wikiIcon = (type: WikiPayload['type']): IconName => OWN[type] ?? worldIcon(type);
