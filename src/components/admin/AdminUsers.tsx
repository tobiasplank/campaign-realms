/**
 * Admin area: accounts (audit fix WP-02, redesign stage 11). Search, ban with
 * a reason, lift a ban, and give or take admin rights after a question. A
 * table with text buttons on wide screens, rows with a menu on phones.
 */
import { Fragment, useState } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmDialog from '../base/ConfirmDialog';
import EmptyArt from '../base/EmptyArt';
import SearchField from '../base/SearchField';
import TextField from '../base/TextField';
import UserAvatar from '../base/UserAvatar';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/admin';
import type { AdminUserRow } from '../../lib/admin/lists';
import { arr, bool, nullable, obj, str, type Parser } from '../../lib/api/wire';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import '../../styles/admin.css';
import AdminQuestion from './AdminQuestion';
import { useAdminRows } from './useAdminRows';

const REASON_MAX = 500;

const rowsWire: Parser<AdminUserRow[]> = arr(
  obj({ id: str, username: str, displayName: nullable(str), email: nullable(str), avatarUrl: nullable(str), isAdmin: bool, isBanned: bool, mfaEnabled: bool }),
);
/** A long address goes on in a new line after a sign; what follows the "@" stays together */
const addressParts = (address: string) =>
  address.split(/(?<=@|[._+-](?=.*@))/).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ));
const wordsOf = (user: AdminUserRow) => [user.username, user.displayName, user.email];
const nameOf = (user: AdminUserRow) => user.displayName || user.username;

type Asked = { what: 'ban' | 'promote' | 'demote'; user: AdminUserRow };

export default function AdminUsers({ users, total, currentUserId, lang }: { users: AdminUserRow[]; total: number | null; currentUserId: string; lang: Locale }) {
  const labels = getTranslations(lang).admin;
  const { usersSection: text, messages } = labels;
  const list = useAdminRows({ rows: users, total, url: '/api/admin/users', rowsParser: rowsWire, answerKey: 'users', words: wordsOf });
  const [asked, setAsked] = useState<Asked | null>(null);
  const [reason, setReason] = useState('');
  const whole = new Intl.NumberFormat(lang);

  const ask = (what: Asked['what'], user: AdminUserRow) => {
    setReason(messages.banReasonDefault);
    setAsked({ what, user });
  };

  const ban = async (user: AdminUserRow) => {
    if (!(await list.act(user.id, '/api/admin/users/ban', { userId: user.id, reason: reason.trim() || messages.banReasonDefault }, messages.banError))) return;
    list.change(user.id, { isBanned: true });
    setAsked(null);
    showToast(formatMessage(messages.banSuccess, { username: user.username }), 'success');
  };
  const unban = async (user: AdminUserRow) => {
    if (!(await list.act(user.id, '/api/admin/users/unban', { userId: user.id }, messages.unbanError))) return;
    list.change(user.id, { isBanned: false });
    showToast(messages.unbanSuccess, 'success');
  };
  const setAdmin = async (user: AdminUserRow, isAdmin: boolean) => {
    if (!(await list.act(user.id, '/api/admin/users/toggle-admin', { userId: user.id, isAdmin }, messages.adminToggleError))) return;
    list.change(user.id, { isAdmin });
    setAsked(null);
    showToast(messages.adminToggleSuccess, 'success');
  };

  const actionsOf = (user: AdminUserRow): ActionMenuItem[] => [
    ...(user.isAdmin ? [{ id: 'demote', icon: 'key' as const, label: text.demoteAdminBtn, onSelect: () => ask('demote', user) }] : []),
    // Someone locked out is let in again before anything else
    ...(!user.isAdmin && !user.isBanned ? [{ id: 'promote', icon: 'key' as const, label: text.promoteAdminBtn, hint: text.promoteHint, onSelect: () => ask('promote', user) }] : []),
    user.isBanned
      ? { id: 'unban', icon: 'lock-open', label: text.unbanUserBtn, onSelect: () => void unban(user) }
      : { id: 'ban', icon: 'lock', tone: 'danger', label: text.banUserBtn, hint: text.banHint, onSelect: () => ask('ban', user) },
  ];

  const target = asked && { username: `@${asked.user.username}` };
  const busy = asked !== null && list.busyId === asked.user.id;
  return (
    <div className="space-y-3">
      <SearchField label={text.searchLabel} hideLabel value={list.query} onChange={list.setQuery} placeholder={text.searchPlaceholder} clearLabel={text.clearSearch} className="realm-admin__search" />

      {list.hasFailed && (
        <Alert
          tone="danger"
          action={
            <Button size="sm" variant="ghost" onClick={list.retry}>
              {labels.retry}
            </Button>
          }
        >
          {text.searchFailed}
        </Alert>
      )}
      {list.visible.length === 0 && !list.searching && !list.hasFailed && (
        <EmptyArt size="stage" title={text.emptyUsersTitle}>
          {text.emptyUsersDesc}
        </EmptyArt>
      )}
      {list.visible.length > 0 && (
        <div role="table" aria-label={text.table} className="realm-admin-table realm-admin-table--users text-xs">
          <div role="rowgroup" className="sr-only xl:not-sr-only">
            <div role="row" className="px-4 text-2xs text-fg-secondary">
              <span role="columnheader">{text.colName}</span>
              <span role="columnheader">{text.colEmail}</span>
              <span role="columnheader">{text.colRole}</span>
              <span role="columnheader" className="sr-only">
                {text.colActions}
              </span>
            </div>
          </div>
          <div role="rowgroup" className="realm-surface realm-list-rule px-4">
            {list.visible.map((user) => (
              <div role="row" key={user.id} data-admin-row={user.id}>
                <div role="cell" className="flex items-center gap-3">
                  <UserAvatar src={user.avatarUrl} name={nameOf(user)} size="md" />
                  <span className="min-w-0">
                    <strong className="block truncate font-serif text-lg leading-tight font-medium" title={nameOf(user)}>{nameOf(user)}</strong>
                    <span className="block truncate text-2xs text-fg-secondary" title={`@${user.username}`}>@{user.username}</span>
                  </span>
                </div>
                <div role="cell" className="order-1 col-span-2 pl-14 text-fg-secondary empty:hidden xl:order-none xl:col-span-1 xl:pl-0 xl:text-fg xl:empty:block">
                  {user.email && addressParts(user.email)}
                </div>
                <div role="cell" className="order-1 col-span-2 pl-14 xl:order-none xl:col-span-1 xl:pl-0">
                  {user.isBanned && <strong className="text-danger">{text.statusBanned}</strong>}
                  {user.isBanned && (user.isAdmin || user.mfaEnabled) && ', '}
                  {user.isAdmin && <strong className="text-gold">{text.statusAdmin}</strong>}
                  {user.isAdmin && user.mfaEnabled && ', '}
                  {user.mfaEnabled && text.mfaTag}
                  {!user.isBanned && !user.isAdmin && !user.mfaEnabled && <span className="text-fg-secondary">{text.noMfa}</span>}
                </div>
                <div role="cell" className="justify-self-end text-right">
                  {user.id === currentUserId ? (
                    <span className="text-fg-secondary">{text.self}</span>
                  ) : (
                    <>
                      <span className="xl:hidden">
                        <ActionMenu label={formatMessage(text.actionsFor, { name: nameOf(user) })} items={actionsOf(user)} busy={list.busyId === user.id} />
                      </span>
                      <span className="hidden flex-wrap justify-end gap-x-4 xl:flex">
                        {actionsOf(user).map((action) => (
                          <Button
                            key={action.id}
                            size="sm"
                            variant={action.tone === 'danger' ? 'danger' : 'ghost'}
                            aria-label={`${action.label}, ${nameOf(user)}`}
                            busy={list.busyId === user.id && action.id === 'unban'}
                            disabled={list.busyId !== null}
                            onClick={action.onSelect}
                          >
                            {action.label}
                          </Button>
                        ))}
                      </span>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {list.hidden && <p className="text-xs text-fg-secondary">{formatMessage(text.shown, { shown: whole.format(list.hidden.shown), total: whole.format(list.hidden.total) })}</p>}

      <AdminQuestion
        open={asked?.what === 'ban'}
        title={text.banConfirmTitle}
        label={text.confirmBanBtn}
        cancelLabel={labels.cancel}
        closeLabel={labels.close}
        busy={busy}
        onConfirm={() => asked && void ban(asked.user)}
        onClose={() => setAsked(null)}
      >
        {target && <p>{formatMessage(text.banConfirmText, target)}</p>}
        <TextField label={text.banReasonLabel} value={reason} onChange={setReason} rows={3} maxLength={REASON_MAX} hint={text.reasonHint} />
      </AdminQuestion>
      <AdminQuestion
        open={asked?.what === 'promote'}
        title={text.promoteTitle}
        label={text.confirmPromoteBtn}
        cancelLabel={labels.cancel}
        closeLabel={labels.close}
        harmless
        busy={busy}
        onConfirm={() => asked && void setAdmin(asked.user, true)}
        onClose={() => setAsked(null)}
      >
        {target && <p>{formatMessage(text.promoteText, target)}</p>}
      </AdminQuestion>
      <ConfirmDialog
        open={asked?.what === 'demote'}
        title={text.demoteTitle}
        label={text.confirmDemoteBtn}
        keepLabel={labels.cancel}
        closeLabel={labels.close}
        busy={busy}
        onConfirm={() => asked && void setAdmin(asked.user, false)}
        onClose={() => setAsked(null)}
      >
        {target && formatMessage(text.demoteText, target)}
      </ConfirmDialog>
    </div>
  );
}
