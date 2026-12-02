/**
 * Alert: React counterpart of Alert.astro, same .realm-alert styling.
 */
import type { ReactNode } from 'react';
import Icon, { type IconName } from './Icon';
import type { AlertTone } from '../../lib/ui/alert';

const TONE_ICONS: Record<AlertTone, IconName> = {
  success: 'check-circle',
  warning: 'warning',
  danger: 'alert-circle',
  info: 'info',
};

interface AlertProps {
  tone?: AlertTone;
  className?: string;
  children: ReactNode;
}

export default function Alert({ tone = 'info', className, children }: AlertProps) {
  return (
    <div
      className={className ? `realm-alert ${className}` : 'realm-alert'}
      data-tone={tone}
      role={tone === 'danger' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <Icon name={TONE_ICONS[tone]} className="shrink-0 mt-0.5" />
      <span className="realm-alert__message">{children}</span>
    </div>
  );
}
