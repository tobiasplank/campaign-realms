/**
 * Admin console: account moderation (audit fix WP-02, finding F-A7-10).
 * Search, ban with a reason in a dialog, lift a ban, and grant or revoke admin
 * rights after a confirmation. Replaces the native prompts of the older page.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Dialog from '../base/Dialog';
import EntityAvatar from '../base/EntityAvatar';
import SearchField from '../base/SearchField';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { ServerMessageError } from '../../lib/ui/serverMessage';
import { showFailure, showToast } from '../../lib/ui/toast';
import { postAdmin } from './adminFetch';

export interface AdminUserRow {
  id: string;
  username: string;
  displayName: string | null;
  email: string | null;
  avatarUrl: string | null;
  isAdmin: boolean;
  isBanned: boolean;
  mfaEnabled: boolean;
}

interface AdminUsersProps {
  users: AdminUserRow[];
  currentUserId: string;
  labels: TranslationDictionary['admin'];
}

const REASON_MAX = 500;

export default function AdminUsers({ users: initialUsers, currentUserId, labels }: AdminUsersProps) {
  const text = labels.usersSection;
  const messages = labels.messages;
  const [users, setUsers] = useState(initialUsers);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banTarget, setBanTarget] = useState<AdminUserRow | null>(null);
  const [reason, setReason] = useState('');

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return users;
    return users.filter((user) =>
      [user.username, user.displayName ?? '', user.email ?? ''].some((value) => value.toLowerCase().includes(needle)),
    );
  }, [users, query]);

  const update = (id: string, change: Partial<AdminUserRow>) =>
    setUsers((current) => current.map((user) => (user.id === id ? { ...user, ...change } : user)));

  async function run(id: string, url: string, payload: Record<string, unknown>, fallback: string): Promise<boolean> {
    setBusyId(id);
    try {
      const result = await postAdmin(url, payload);
      if (!result.ok) {
        showFailure(new ServerMessageError(result.message ?? '', result.status), fallback);
        return false;
      }
      return true;
    } catch (err) {
      console.error('[admin] User action failed:', err instanceof Error ? err.name : 'unknown');
      showToast(fallback, 'danger');
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function confirmBan() {
    if (!banTarget) return;
    const target = banTarget;
    const ok = await run(target.id, '/api/admin/users/ban', { userId: target.id, reason: reason.trim() || messages.banReasonDefault }, messages.banError);
    if (!ok) return;
    update(target.id, { isBanned: true });
    setBanTarget(null);
    showToast(formatMessage(messages.banSuccess, { username: target.username }), 'success');
  }

  async function unban(user: AdminUserRow) {
    if (!(await run(user.id, '/api/admin/users/unban', { userId: user.id }, messages.unbanError))) return;
    update(user.id, { isBanned: false });
    showToast(messages.unbanSuccess, 'success');
  }

  async function toggleAdmin(user: AdminUserRow) {
    const next = !user.isAdmin;
    if (!(await run(user.id, '/api/admin/users/toggle-admin', { userId: user.id, isAdmin: next }, messages.adminToggleError))) return;
    update(user.id, { isAdmin: next });
    showToast(messages.adminToggleSuccess, 'success');
  }

  return (
    <div className="space-y-4">
      <SearchField
        label={text.searchLabel}
        hideLabel
        value={query}
        onChange={setQuery}
        placeholder={text.searchPlaceholder}
        clearLabel={text.clearSearch}
        className="w-full sm:w-72"
      />

      {visible.length === 0 ? (
        <div className="rounded-xl border border-line-subtle bg-surface-sunken p-6 text-center">
          <p className="font-serif font-bold text-fg">{text.emptyUsersTitle}</p>
          <p className="mt-1 text-xs text-fg-muted">{text.emptyUsersDesc}</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {visible.map((user) => {
            const self = user.id === currentUserId;
            const busy = busyId === user.id;
            return (
              <li
                key={user.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-line-subtle bg-canvas p-4 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <EntityAvatar src={user.avatarUrl} size="sm" fallback="user" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-serif text-sm font-bold text-fg">{user.displayName || user.username}</span>
                      <span className="truncate font-mono text-xs text-fg-muted">@{user.username}</span>
                      {user.isAdmin && <Tag variant="gold">{text.statusAdmin}</Tag>}
                      {user.isBanned && <Tag variant="danger">{text.statusBanned}</Tag>}
                      {user.mfaEnabled && <Tag variant="neutral">{text.mfaTag}</Tag>}
                    </div>
                    {user.email && <p className="truncate font-mono text-xs text-fg-muted">{user.email}</p>}
                  </div>
                </div>

                {!self && (
                  <div className="flex shrink-0 flex-wrap items-center gap-2 self-end sm:self-center">
                    <ConfirmButton
                      variant={user.isAdmin ? 'secondary' : 'ghost'}
                      confirmLabel={user.isAdmin ? text.demoteAdminConfirm : text.promoteAdminConfirm}
                      onConfirm={() => toggleAdmin(user)}
                      busy={busy}
                      disabled={busyId !== null && !busy}
                    >
                      {user.isAdmin ? text.demoteAdminBtn : text.promoteAdminBtn}
                    </ConfirmButton>
                    {user.isBanned ? (
                      <Button variant="primary" size="sm" busy={busy} disabled={busyId !== null && !busy} onClick={() => unban(user)}>
                        {text.unbanUserBtn}
                      </Button>
                    ) : (
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={busyId !== null}
                        onClick={() => {
                          setReason(messages.banReasonDefault);
                          setBanTarget(user);
                        }}
                      >
                        {text.banUserBtn}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={banTarget !== null}
        title={text.banConfirmTitle}
        description={banTarget ? formatMessage(text.banConfirmText, { username: banTarget.username }) : undefined}
        onClose={() => setBanTarget(null)}
        closeLabel={text.cancel}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setBanTarget(null)}>
              {text.cancel}
            </Button>
            <Button variant="danger" size="sm" busy={banTarget !== null && busyId === banTarget.id} onClick={confirmBan}>
              {text.confirmBanBtn}
            </Button>
          </>
        }
      >
        <TextField label={text.banReasonLabel} value={reason} onChange={setReason} rows={3} maxLength={REASON_MAX} />
      </Dialog>
    </div>
  );
}
