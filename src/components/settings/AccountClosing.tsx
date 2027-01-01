/**
 * The button that opens the warning before one's own account is deleted
 * (plan documentation/20261225_plan_account_deletion.md). The dialog loads
 * when it is opened.
 */
import { useState, type ComponentProps } from 'react';
import Button from '../base/Button';
import { later } from '../base/Later';

const AccountClosingDialog = later(() => import('./AccountClosingDialog'));

export default function AccountClosing({ label, ...props }: { label: string } & Omit<ComponentProps<typeof AccountClosingDialog>, 'onClose'>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="danger" icon="trash" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && <AccountClosingDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
