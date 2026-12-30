/**
 * Placeholders for content that needs the member's keys (plan
 * 20261223_audit_2a_fixplan.md, S3): grey bars in the size of what comes,
 * so the page doesn't move when it arrives. They also render on the server
 * (slot "fallback" of client-only islands). `KeptArea` gives an area the
 * height it had on the last visit until its content is there.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Icon from './Icon';
import { readKeptHeight, storeKeptHeight } from '../../lib/ui/keptHeights';

/** One grey bar; the classes give its size */
export function PlaceholderBar({ className }: { className: string }) {
  return <span className={`realm-placeholder ${className}`} aria-hidden="true" />;
}

const WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/6', 'w-3/5'];

/** Lines of a list: a symbol and a sentence each */
export function PlaceholderRows({ count, className = 'h-9' }: { count: number; className?: string }) {
  return (
    <div className="space-y-1" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={`flex items-center gap-3 ${className}`}>
          <PlaceholderBar className="size-5 shrink-0" />
          <PlaceholderBar className={`h-3 ${WIDTHS[index % WIDTHS.length]}`} />
        </div>
      ))}
    </div>
  );
}

/** Says in words what the bars stand for ("Quests werden geladen"); shown after a moment ([UI-6]) */
export function LoadingNote({ children }: { children: ReactNode }) {
  return (
    <p className="realm-loading-note" role="status">
      <Icon name="hourglass" />
      {children}
    </p>
  );
}

/** Character cards in the grid of the dashboard panels */
export function PlaceholderCards({ count }: { count: number }) {
  return (
    <div className="realm-character-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="realm-character-card">
          <PlaceholderBar className="size-12 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <PlaceholderBar className="h-3 w-1/2" />
            <PlaceholderBar className="h-2.5 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

interface KeptAreaProps {
  /** Unique on this device: page, id of the campaign, area */
  area: string;
  /** The content is there; until then `placeholder` fills the area */
  ready: boolean;
  placeholder: ReactNode;
  /** Without a height from the last visit: keep a place in the placeholder's own size (default), or none */
  expected?: boolean;
  /** Where the area stands on its page, while it loads and afterwards */
  className?: string;
  /** null or false: nothing to show, which the next visit remembers too */
  children: ReactNode;
}

export function KeptArea({ area, ready, placeholder, expected = true, className, children }: KeptAreaProps) {
  const box = useRef<HTMLDivElement>(null);
  const [kept] = useState(() => readKeptHeight(area));
  const shown = children !== null && children !== undefined && children !== false;

  useEffect(() => {
    if (!ready) return;
    const element = box.current;
    if (!shown || !element) {
      storeKeptHeight(area, 0);
      return;
    }
    // Follows later changes (rows answered, pictures loaded), one write per pause
    let timer = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // 0 while a parent is hidden, which says nothing about the area
        if (element.offsetHeight > 0) storeKeptHeight(area, element.offsetHeight);
      }, 500);
    });
    observer.observe(element);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [area, ready, shown]);

  if (ready) return shown ? <div ref={box} className={className}>{children}</div> : null;
  if (kept === 0) return null;
  // Hidden rather than left out: the server doesn't know the height, the page's script does
  return (
    <div data-kept-area={area} className={className} style={kept !== null ? { height: kept } : expected ? undefined : { display: 'none' }}>
      {placeholder}
    </div>
  );
}
