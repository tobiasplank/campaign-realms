/**
 * BackLink: small "Back to <page>" link that leads to the page the visitor
 * came from (dashboard, campaign, later a wiki entry) and names it after
 * that page's title, see src/lib/ui/backTarget.ts. Renders the fallback on
 * the server and switches to the real origin once mounted.
 */
import { useEffect, useState } from 'react';
import Icon from './Icon';
import type { TranslationDictionary } from '../../i18n/en';
import { resolveBackTarget, type BackTarget } from '../../lib/ui/backTarget';
import { formatMessage } from '../../lib/ui/format';

interface BackLinkProps {
  labels: TranslationDictionary['ui'];
  /** Used when the origin is unknown (opened directly, from a bookmark) */
  fallback?: string;
  /** Name of the fallback page when it wasn't visited in this tab yet */
  fallbackName?: string;
  className?: string;
}

export default function BackLink({ labels, fallback = '/dashboard', fallbackName, className }: BackLinkProps) {
  const [target, setTarget] = useState<BackTarget>({ href: fallback, name: null });
  useEffect(() => setTarget(resolveBackTarget(fallback)), [fallback]);
  const name = target.name ?? (target.href === fallback ? fallbackName : null);
  return (
    <a href={target.href} className={['realm-back-link inline-flex items-center gap-1.5 min-h-6 text-xs text-fg-muted hover:text-fg min-w-0', className].filter(Boolean).join(' ')}>
      <Icon name="arrow-left" />
      <span className="truncate">{!name ? labels.back : target.href === '/dashboard' ? labels.backToDashboard : formatMessage(labels.backTo, { page: name })}</span>
    </a>
  );
}
