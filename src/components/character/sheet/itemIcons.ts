/** Icon per item card kind, shared by the item cards, the list and the paper doll sockets */
import type { IconName } from '../../../lib/icons/registry.generated';
import type { CardKind } from '../../../lib/items/cards';

export const KIND_ICONS: Record<CardKind, IconName> = {
  weapon: 'slot-weapon',
  armor: 'shield',
  clothing: 'slot-chest',
  focus: 'gem',
  light: 'sun',
  consumable: 'flask',
  container: 'backpack',
  ammunition: 'crosshair',
  tool: 'wrench',
  gear: 'package',
  text: 'package',
};
