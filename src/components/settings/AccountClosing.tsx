/**
 * The button that opens the warning before one's own account is deleted
 * (plan documentation/20261225_plan_account_deletion.md). The dialog loads
 * when it is opened.
 */
import { useState } from 'react';
import Button from '../base/Button';
import { later } from '../base/Later';
import type { Locale } from '../../i18n';

const AccountClosingDialog = later(() => import('./AccountClosingDialog'));

export default function AccountClosing({ lang, userId, label }: { lang: Locale; userId: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="danger" icon="trash" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && <AccountClosingDialog lang={lang} userId={userId} onClose={() => setOpen(false)} />}
    </>
  );
}
