/**
 * FloatingActionButton: hexagonal icon button for floating actions (e.g. the
 * roll log at the bottom right). Positioning is up to the caller; the shape
 * and colors come from the token-based .realm-fab classes in global.css.
 */
import type { ButtonHTMLAttributes, Ref } from 'react';
import Icon, { type IconName } from './Icon';

interface FloatingActionButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  /** Accessible name; the button shows only the icon. */
  label: string;
  ref?: Ref<HTMLButtonElement>;
}

export default function FloatingActionButton({
  icon,
  label,
  type = 'button',
  className,
  title,
  ...rest
}: FloatingActionButtonProps) {
  const classes = ['realm-fab', className].filter(Boolean).join(' ');

  return (
    <button type={type} className={classes} aria-label={label} title={title ?? label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}
