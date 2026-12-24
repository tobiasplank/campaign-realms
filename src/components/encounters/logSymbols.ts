/**
 * Symbols of actions in an encounter (S2, S3): the action panel's standard
 * action buttons and the log's entries use the same ones.
 */
import type { IconName } from '../base/Icon';
import type { LogSymbol } from '../../lib/encounters/fightLog';
import type { ActAction } from '../../lib/play/standardActions';

export const ACT_ICONS: Record<ActAction, IconName> = {
  dash: 'footprints',
  disengage: 'log-out',
  dodge: 'shield',
  help: 'handshake',
  hide: 'eye-off',
  influence: 'message-square',
  ready: 'hourglass',
  search: 'search',
  study: 'book-open',
  utilize: 'wrench',
};

export const LOG_ICONS: Record<LogSymbol, IconName> = {
  ...ACT_ICONS,
  melee: 'slot-weapon',
  ranged: 'ranged-weapon',
  spell: 'wand',
  heal: 'heart',
  effect: 'sparkles',
  save: 'shield-check',
  condition: 'shield-alert',
  roll: 'dices',
  pause: 'circle-pause',
  faction: 'flag',
  chase: 'footprints',
  grab: 'handshake',
};
