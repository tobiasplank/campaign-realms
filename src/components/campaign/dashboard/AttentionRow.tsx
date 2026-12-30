/** A row of "Needs you" on the campaign's overview: what waits, and where it is answered (CampaignDashboard.tsx, OwnNeeds.tsx) */
import type { ReactNode } from 'react';
import '../../../styles/dashboard.css';

export default function AttentionRow({ text, meta, href, linkLabel, children }: { text: ReactNode; meta?: string; href?: string; linkLabel?: string; children?: ReactNode }) {
  return (
    <li className="realm-open-point">
      <div className="realm-open-point__text">
        <p>{text}</p>
        {meta && <p className="text-2xs text-fg-muted">{meta}</p>}
      </div>
      <div className="realm-open-point__acts empty:hidden">
        {children}
        {href && linkLabel && (
          <a href={href} className="realm-btn realm-btn--ghost realm-btn--sm">
            {linkLabel}
          </a>
        )}
      </div>
    </li>
  );
}
