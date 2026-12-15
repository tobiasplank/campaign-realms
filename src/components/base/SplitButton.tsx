/**
 * SplitButton: a main action with an arrow that opens further actions
 * (React islands), e.g. "Heal" with "As temporary hit points". The arrow
 * half is the trigger of an ActionMenu, so keyboard and closing behave like
 * every other menu.
 */
import type { ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from './ActionMenu';
import Button from './Button';
import type { IconName } from './Icon';

interface SplitButtonProps {
  children: ReactNode;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'danger';
  size?: 'sm' | 'md';
  onClick: () => void;
  disabled?: boolean;
  /** Only the main half is off (its way is used up); the arrow still offers the others */
  mainDisabled?: boolean;
  /** Accessible name of the arrow, e.g. "More healing options" */
  menuLabel: string;
  items: ActionMenuItem[];
  className?: string;
}

export default function SplitButton({ children, icon, variant = 'primary', size = 'sm', onClick, disabled = false, mainDisabled = false, menuLabel, items, className }: SplitButtonProps) {
  return (
    <div className={`realm-split-button${className ? ` ${className}` : ''}`}>
      <Button variant={variant} size={size} icon={icon} className="realm-split-button__main" disabled={disabled || mainDisabled} onClick={onClick}>
        {children}
      </Button>
      <ActionMenu
        label={menuLabel}
        trigger={{ icon: 'chevron-down', className: `realm-btn realm-btn--${variant} realm-btn--${size} realm-split-button__arrow` }}
        disabled={disabled}
        items={items}
      />
    </div>
  );
}
