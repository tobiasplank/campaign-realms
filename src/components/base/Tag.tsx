/**
 * Tag: React counterpart of Tag.astro for islands. A status word in
 * its color (.realm-tag in src/styles/paint.css).
 */
import type { ReactNode } from 'react';

type TagVariant = 'primary' | 'gold' | 'neutral' | 'success' | 'warning' | 'danger';

interface TagProps {
  variant?: TagVariant;
  className?: string;
  /** Hover text; screen readers need the same text inside the tag */
  title?: string;
  children: ReactNode;
}

export default function Tag({ variant = 'neutral', className, title, children }: TagProps) {
  return (
    <span title={title} data-tone={variant} className={className ? `realm-tag ${className}` : 'realm-tag'}>
      {children}
    </span>
  );
}
