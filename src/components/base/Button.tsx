/**
 * Button: React counterpart of Button.astro for interactive islands.
 * Styled by the token-based .realm-btn classes in global.css.
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import Icon, { type IconName } from './Icon';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  /** Octagon: the fantasy shape of Button.astro for prominent calls to action */
  shape?: 'default' | 'octagon';
  icon?: IconName;
  /** `danger-hover`: looks like its variant and turns red only on hover and focus (Delete beside equal actions) */
  tone?: 'danger-hover';
  /** Shows a spinner and disables the button. */
  busy?: boolean;
  fullWidth?: boolean;
  children?: ReactNode;
}

export default function Button({
  variant = 'secondary',
  size = 'md',
  shape = 'default',
  icon,
  tone,
  busy = false,
  fullWidth = false,
  type = 'button',
  className,
  disabled,
  children,
  ...rest
}: ButtonProps) {
  const classes = ['realm-btn', `realm-btn--${variant}`, `realm-btn--${size}`, shape === 'octagon' && 'realm-btn--octagon', tone && `realm-btn--${tone}`, fullWidth && 'w-full', className]
    .filter(Boolean)
    .join(' ');

  return (
    <button type={type} className={classes} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <Icon name="loader" className="animate-spin" /> : icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
