/** A row of "Needs you" on the campaign's overview: what waits, and where it is answered (CampaignDashboard.tsx, OwnNeeds.tsx) */
import type { ReactNode } from 'react';
import Icon, { type IconName } from '../../base/Icon';

export default function AttentionRow({ icon, text, meta, href, linkLabel, children }: { icon: IconName; text: ReactNode; meta?: string; href?: string; linkLabel?: string; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border border-line-subtle bg-surface-sunken p-3">
      <Icon name={icon} className="shrink-0 text-gold" />
      <div className="min-w-0 flex-1">
        {href ? (
          <a href={href} className="text-sm text-fg hover:text-accent">
            {text}
          </a>
        ) : (
          <p className="text-sm text-fg">{text}</p>
        )}
        {meta && <p className="text-2xs text-fg-muted">{meta}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {children}
        {href && linkLabel && (
          <a href={href} className="realm-btn realm-btn--ghost realm-btn--sm">
            <Icon name="arrow-right" />
            {linkLabel}
          </a>
        )}
      </div>
    </li>
  );
}
