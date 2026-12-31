/**
 * A zone of the campaign's overview (redesign, stage 5): heading, a short
 * note beside it and text actions, without a frame. Where it stands on the
 * page says its `place` (dashboard.css), on the zone or on the area around it.
 */
import type { ReactNode } from 'react';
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

interface Props {
  title: string;
  note?: ReactNode;
  actions?: ReactNode;
  /** Two actions stand below the content on phones */
  acts?: 'below';
  place?: OverviewPlace;
  children: ReactNode;
}

export default function OverviewZone({ title, note, actions, acts, place, children }: Props) {
  return (
    <section className={place ? `realm-zone ${PLACE[place]}` : 'realm-zone'} data-acts={acts}>
      <h2 className="realm-zone__title">{title}</h2>
      {note && <p className="realm-zone__note">{note}</p>}
      {actions && <div className="realm-zone__actions">{actions}</div>}
      <div className="realm-zone__body">{children}</div>
    </section>
  );
}
