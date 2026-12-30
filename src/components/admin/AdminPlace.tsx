/**
 * A place inside a section of the admin area: a new link, one entry, one note
 * (redesign, stage 11). On phones it takes the place of the section's title
 * and tabs (admin.css), with a way back; wide screens keep them.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import Icon from '../base/Icon';
import '../../styles/admin.css';

interface AdminPlaceProps {
  title: string;
  /** What it belongs to */
  sub: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}

export default function AdminPlace({ title, sub, closeLabel, onClose, children }: AdminPlaceProps) {
  const head = useRef<HTMLHeadingElement>(null);
  // The list it opened from is gone: reading goes on at the top
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    head.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="realm-admin__place">
      <div className="mb-4 flex min-h-26 items-start justify-between gap-3 lg:hidden">
        <div className="realm-on-picture min-w-0">
          <h2 ref={head} tabIndex={-1} className="font-serif text-3xl leading-tight break-words text-heading outline-none">
            {title}
          </h2>
          <p className="text-sm">{sub}</p>
        </div>
        <button type="button" className="realm-btn realm-btn--icon -mr-2 shrink-0" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      {children}
    </div>
  );
}
