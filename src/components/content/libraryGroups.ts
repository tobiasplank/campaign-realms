/** The areas the library and the member's own content are read by (redesign, plan 20261230_plan_redesign_foundation.md, stage 10) */
import type { IconName } from '../base/Icon';
import { LIBRARY_KINDS, type LibraryKind } from '../../lib/campaignContent/resolve';

export const LIBRARY_GROUPS = {
  all: { icon: 'layout-grid', kinds: LIBRARY_KINDS },
  character: { icon: 'user', kinds: ['class', 'subclass', 'species', 'background', 'feat', 'language'] },
  spells: { icon: 'wand', kinds: ['spell'] },
  items: { icon: 'package', kinds: ['item'] },
  creatures: { icon: 'skull', kinds: ['monster', 'commoner'] },
} as const satisfies Record<string, { icon: IconName; kinds: readonly LibraryKind[] }>;

export type LibraryGroup = keyof typeof LIBRARY_GROUPS;
export const LIBRARY_GROUP_IDS = ['all', 'character', 'spells', 'items', 'creatures'] as const satisfies readonly LibraryGroup[];

/** Entries a list shows at first, and with every "Show more" */
export const LIBRARY_PAGE = 24;
/** From here on a list and the open entry have room beside each other */
export const LIBRARY_BESIDE = '80rem';
