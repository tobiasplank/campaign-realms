/**
 * ConfirmButton: a destructive action that needs a second click.
 *
 * The first click arms the button in place ("Really remove?", danger style).
 * Only a second click within `timeoutMs` runs onConfirm. Escape, losing focus
 * or the timeout return it to the resting state.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Button from './Button';
import type { IconName } from './Icon';

interface ConfirmButtonProps {
  /** Label in the resting state */
  children: ReactNode;
  /** Label once armed, e.g. "Really remove?" */
  confirmLabel: string;
  onConfirm: () => void | Promise<void>;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  icon?: IconName;
  /** Resting look of the variant, red on hover and focus (see Button) */
  tone?: 'danger-hover';
  busy?: boolean;
  disabled?: boolean;
  timeoutMs?: number;
  className?: string;
  /** Accessible name in the resting state when the label is visually hidden */
  ariaLabel?: string;
}

export default function ConfirmButton({
  children,
  confirmLabel,
  onConfirm,
  variant = 'ghost',
  size = 'sm',
  icon,
  tone,
  busy = false,
  disabled = false,
  timeoutMs = 5000,
  className,
  ariaLabel,
}: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const disarm = () => {
    window.clearTimeout(timer.current);
    setArmed(false);
  };

  useEffect(() => {
    if (!armed) return;
    timer.current = window.setTimeout(() => setArmed(false), timeoutMs);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') disarm();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [armed, timeoutMs]);

  const handleClick = async () => {
    if (!armed) {
      setArmed(true);
      return;
    }
    disarm();
    await onConfirm();
  };

  return (
    <Button
      variant={armed ? 'danger' : variant}
      size={size}
      icon={armed ? 'alert-circle' : icon}
      tone={armed ? undefined : tone}
      busy={busy}
      disabled={disabled}
      className={className}
      onClick={handleClick}
      onBlur={disarm}
      aria-label={armed ? undefined : ariaLabel}
    >
      <span aria-live="polite">{armed ? confirmLabel : children}</span>
    </Button>
  );
}
