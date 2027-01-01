/**
 * Admin console: accounts on their way out (plan
 * documentation/20261225_plan_account_deletion.md). Shows the deadlines, how
 * many contributions still wait and what runs late. Nothing to see while nobody leaves.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/closing';
import { FORGET_DAYS, fetchClosingAccounts, graceEnd, type ClosingList } from '../../lib/closing/client';
import { formatCount, formatMessage } from '../../lib/ui/format';

const DAY_MS = 86_400_000;

export default function AdminClosing({ lang }: { lang: Locale }) {
  const { closing, ui } = getTranslations(lang);
  const t = closing.admin;
  const [list, setList] = useState<ClosingList | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setList(await fetchClosingAccounts());
      setFailed(false);
    } catch (err) {
      console.error('[closing] Loading the accounts failed:', err);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const { backup } = list ?? {};
  const day = (at: string) => new Date(at).toLocaleDateString(lang, { dateStyle: 'long' });
  const date = (at: string | number) => new Date(at).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });

  if (failed) return <Alert tone="danger">{closing.errors.loadFailed}</Alert>;
  if (!list) return null;
  return (
    <section className="space-y-3" aria-labelledby="admin-closing-heading">
      <h3 id="admin-closing-heading" className="font-serif text-lg font-bold text-heading">
        {t.title}
      </h3>
      {backup && (
        <Alert tone="danger" title={closing.backup.heading}>
          {[closing.backup.text, backup.over ? closing.backup.over : closing.backup.goes, closing.backup.todo].map((text) => (
            <span key={text} className="block">
              {formatMessage(text, { since: day(backup.since), gone: day(backup.gone) })}
            </span>
          ))}
        </Alert>
      )}
      {list.alarms.map((alarm) => (
        <Alert key={alarm} tone="danger">
          {closing.alarm[alarm]}
        </Alert>
      ))}
      {list.accounts.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.empty}</p>
      ) : (
        <ul className="divide-y divide-line-subtle">
          {list.accounts.map((account) => (
            <li key={account.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold text-fg">{account.name ?? ui.formerMember}</p>
                <p className="text-xs text-fg-muted">
                  {account.deletedAt ? formatMessage(t.deleted, { date: date(Date.parse(account.since) + FORGET_DAYS * DAY_MS) }) : account.begunAt ? t.closing : formatMessage(t.waiting, { date: date(graceEnd(account.since).getTime()) })}
                </p>
                {account.unchecked > 0 && <p className="text-xs text-fg-muted">{formatCount(t.unchecked, account.unchecked, lang)}</p>}
                {account.unconfirmed > 0 && <p className="text-xs text-fg-muted">{formatCount(t.unconfirmed, account.unconfirmed, lang)}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-2xs text-fg-faint">{list.checkedAt ? formatMessage(t.checked, { date: date(list.checkedAt) }) : t.neverChecked}</p>
    </section>
  );
}
