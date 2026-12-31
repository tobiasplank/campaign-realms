/**
 * A zone of the campaign's overview (redesign, stage 5): heading, a short
 * note beside it and text actions, without a frame. Where it stands on the
 * page says its class of `PLACE` (overviewPlaces.ts), on the zone or on the area around it.
 */
import type { ReactNode } from 'react';
import '../../../styles/campaign.css';

interface Props {
  title: string;
  note?: ReactNode;
  actions?: ReactNode;
  /** Two actions stand below the content on phones */
  acts?: 'below';
  /** Its place on the overview (`PLACE`) */
  className?: string;
  children: ReactNode;
}

export default function OverviewZone({ title, note, actions, acts, className, children }: Props) {
  return (
    <section className={className ? `realm-zone ${className}` : 'realm-zone'} data-acts={acts}>
      <h2 className="realm-zone__title">{title}</h2>
      {note && <p className="realm-zone__note">{note}</p>}
      {actions && <div className="realm-zone__actions">{actions}</div>}
      <div className="realm-zone__body">{children}</div>
    </section>
  );
}
