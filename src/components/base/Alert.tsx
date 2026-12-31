/**
 * Alert: React counterpart of Alert.astro, same .realm-alert styling. With a
 * `title` it is the note of the patterns: what happened, what now, and one
 * action at its end ("Du wartest auf den Schlüssel").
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
  /** What is the case, in a few words; `children` says what that means */
  title?: string;
  /** Instead of the symbol of the tone */
  icon?: IconName;
  /** One text button at the end */
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export default function Alert({ tone = 'info', title, icon, action, className, children }: AlertProps) {
  return (
    <div
      className={className ? `realm-alert ${className}` : 'realm-alert'}
      data-tone={tone}
      role={tone === 'danger' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <Icon name={icon ?? TONE_ICONS[tone]} className="realm-alert__symbol" />
      <span className="realm-alert__message">
        {title && <strong className="block">{title}</strong>}
        {children}
      </span>
      {action && <span className="realm-alert__action">{action}</span>}
    </div>
  );
}
