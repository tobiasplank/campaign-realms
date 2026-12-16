/**
 * Tag: React counterpart of Tag.astro for islands. Small pill badge in the
 * semantic theme colors.
 */
import type { ReactNode } from 'react';

type TagVariant = 'primary' | 'gold' | 'neutral' | 'success' | 'warning' | 'danger';

const VARIANTS: Record<TagVariant, string> = {
  primary: 'border-line-accent text-accent bg-surface-sunken',
  gold: 'border-line-gold text-gold bg-surface-sunken',
  neutral: 'border-line text-fg-secondary bg-surface-sunken',
  success: 'border-success-line text-success bg-success-surface',
  warning: 'border-warning-line text-warning bg-warning-surface',
  danger: 'border-danger-line text-danger bg-danger-surface',
};

interface TagProps {
  variant?: TagVariant;
  className?: string;
  /** Hover text; screen readers need the same text inside the tag */
  title?: string;
  children: ReactNode;
}

export default function Tag({ variant = 'neutral', className, title, children }: TagProps) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-2xs font-semibold leading-tight ${VARIANTS[variant]} ${className ?? ''}`}
    >
      {children}
    </span>
  );
}
