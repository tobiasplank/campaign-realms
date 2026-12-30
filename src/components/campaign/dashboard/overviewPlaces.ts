/**
 * Where a zone stands on the campaign's overview (dashboard.css). Apart from
 * OverviewZone.tsx, so zones beside the chat don't bring the overview's styles.
 */
import '../../../styles/dashboard.css';

export type OverviewPlace = 'own' | 'needs' | 'group' | 'today' | 'table' | 'since' | 'npcs';

/** Class of a zone's place; the names stand here in full, so each is found in one search */
export const PLACE: Record<OverviewPlace, string> = {
  own: 'realm-overview__own',
  needs: 'realm-overview__needs',
  group: 'realm-overview__group',
  today: 'realm-overview__today',
  table: 'realm-overview__table',
  since: 'realm-overview__since',
  npcs: 'realm-overview__npcs',
};
