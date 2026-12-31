/**
 * PaperButton and its companions (plan 20261221_plan_next_stage/02, 6.2):
 * the base `Button` drawn like the paper it lies on (wax seal, stamped
 * print, torn strip, ink, pencil), so focus, loading and disabled states
 * stay the same. Outside a paper it is the normal button.
 */
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import type { IconName } from '../base/Icon';
import { WaxDisc } from '../base/WaxSeal';
import { usePaper } from './context';
import { buttonLook } from '../../lib/paper/play';

interface PaperButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: 'main' | 'second';
  danger?: boolean;
  icon?: IconName;
  busy?: boolean;
  children: ReactNode;
}

export default function PaperButton({ look = 'second', danger = false, icon, busy, className, children, ...rest }: PaperButtonProps) {
  const lying = usePaper();
  const paper = lying && buttonLook(lying);
  if (!paper) {
    return (
      <Button variant={danger ? 'danger' : look === 'main' ? 'primary' : 'secondary'} size="sm" icon={icon} busy={busy} className={className} {...rest}>
        {children}
      </Button>
    );
  }
  const classes = ['realm-pbtn', `realm-pbtn--${paper}`, `realm-pbtn--${look}`, danger && 'realm-pbtn--danger', className].filter(Boolean).join(' ');
  return (
    <Button icon={icon} busy={busy} className={classes} {...rest}>
      {paper === 'charter' && look === 'main' && (
        <span className="realm-pbtn__wax" aria-hidden="true">
          <WaxDisc />
        </span>
      )}
      <span>{children}</span>
    </Button>
  );
}

/** The three-dot menu of a paper: a round ink button, the entries unfold on the paper itself */
export function PaperMenu({ label, items, disabled, round }: { label: string; items: ActionMenuItem[]; disabled?: boolean; /** Also beside an envelope */ round?: boolean }) {
  const paper = usePaper();
  const drawn = paper !== null || round === true;
  return <ActionMenu label={label} items={items} disabled={disabled} trigger={drawn ? { icon: 'more', className: 'realm-paper__round' } : undefined} inline={drawn} />;
}

interface PaperAskProps {
  question: string;
  confirm: string;
  cancel: string;
  icon?: IconName;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Fields between the question and the buttons */
  children?: ReactNode;
}

/** A question written on the paper: what happens, its fields, the action and Cancel. Escape cancels it, not the paper. */
export function PaperAsk({ question, confirm, cancel, icon, danger = false, busy, disabled, onConfirm, onCancel, children }: PaperAskProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = box.current?.querySelector<HTMLElement>('input, textarea, [role="combobox"]') ?? box.current?.querySelector<HTMLElement>('button:last-of-type');
    target?.focus();
    box.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- Escape answers the question with Cancel
    <div
      ref={box}
      role="alertdialog"
      aria-label={question}
      className={`realm-ask ${danger ? 'realm-ask--danger' : ''}`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <p className="realm-ask__question">{question}</p>
      {children}
      <div className="realm-paper__row">
        <PaperButton look={danger ? 'second' : 'main'} danger={danger} icon={icon} busy={busy} disabled={disabled} onClick={onConfirm}>
          {confirm}
        </PaperButton>
        <PaperButton onClick={onCancel} disabled={busy}>
          {cancel}
        </PaperButton>
      </div>
    </div>
  );
}
