/** The symbol of each quest status */
import type { IconName } from '../base/Icon';
import type { QuestStatus } from '../../lib/quests/quest';

export const STATUS_ICONS: Record<QuestStatus, IconName> = {
  draft: 'pencil',
  offered: 'scroll-text',
  active: 'flag',
  completed: 'check',
  failed: 'ban',
  abandoned: 'close',
  void: 'link-off',
  expired: 'hourglass',
};
