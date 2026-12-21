/**
 * Admin console: registration links for the closed alpha. Create, copy and
 * revoke links; see who registered through which link.
 */
import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import {
  DEFAULT_REGISTRATION_INVITE_EXPIRY_DAYS,
  REGISTRATION_INVITE_EXPIRY_DAYS,
  REGISTRATION_INVITE_MAX_USES,
  REGISTRATION_INVITE_NOTE_MAX,
  registrationInvitePath,
  registrationInviteStatus,
  type RegistrationInviteSummary,
} from '../../lib/auth/registrationInvites';
import { fetchWire, type ErrorFactory } from '../../lib/api/client';
import { arr, int, looseObject, nullable, obj, raw, str, type Parser } from '../../lib/api/wire';

type Labels = TranslationDictionary['admin']['registrationInvites'];

interface RegistrationInvitesProps {
  labels: Labels;
  locale: string;
  registrationOpen: boolean;
}

const UNLIMITED = 'unlimited';

function errorText(labels: Labels, code: string | undefined): string {
  return Object.entries(labels.errors).find(([key]) => key === code)?.[1] ?? labels.errors.createFailed;
}

/** The route answers dictionary codes in `error` ([CODE-6] exception for admin routes) */
class InviteRequestError extends Error {
  constructor(readonly code: string | undefined) {
    super('registration invite request failed');
  }
}

const inviteError: ErrorFactory = (_status, code) => new InviteRequestError(code);

const inviteWire: Parser<RegistrationInviteSummary> = obj({
  id: str,
  code: str,
  note: nullable(str),
  expiresAt: str,
  maxUses: nullable(int),
  useCount: int,
  revokedAt: nullable(str),
  createdAt: str,
  campaignTitle: nullable(str),
  usernames: arr(str),
});

async function copyLink(code: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(new URL(registrationInvitePath(code), window.location.origin).toString());
    return true;
  } catch {
    return false;
  }
}

export default function RegistrationInvites({ labels, locale, registrationOpen }: RegistrationInvitesProps) {
  const [invites, setInvites] = useState<RegistrationInviteSummary[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [note, setNote] = useState('');
  const [expiryDays, setExpiryDays] = useState(String(DEFAULT_REGISTRATION_INVITE_EXPIRY_DAYS));
  const [maxUses, setMaxUses] = useState('1');
  const [campaignInvite, setCampaignInvite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  // Full links for copying by hand; the origin is only known in the browser
  const [origin, setOrigin] = useState('');

  const load = useCallback(async () => {
    try {
      const body = await fetchWire('/api/admin/registration-invites', undefined, looseObject({ invites: arr(inviteWire) }), inviteError);
      setInvites(body.invites);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
  }, [load]);

  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

  const handleCreate = async (event: SubmitEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const init = {
        method: 'POST',
        body: JSON.stringify({ note, expiryDays: Number(expiryDays), maxUses: maxUses === UNLIMITED ? null : Number(maxUses), campaignInvite }),
      };
      const body = await fetchWire('/api/admin/registration-invites', init, looseObject({ code: str }), inviteError).catch((err: unknown) => {
        setError(errorText(labels, err instanceof InviteRequestError ? err.code : undefined));
        return null;
      });
      if (!body) return;
      const copied = await copyLink(body.code);
      showToast(copied ? labels.created : labels.copyFailed, copied ? 'success' : 'warning');
      setNote('');
      setCampaignInvite('');
      await load();
    } catch {
      setError(labels.errors.createFailed);
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setRevoking(id);
    try {
      await fetchWire('/api/admin/registration-invites', { method: 'DELETE', body: JSON.stringify({ id }) }, raw, inviteError);
      showToast(labels.revoked);
      await load();
    } catch {
      showToast(labels.errors.revokeFailed, 'danger');
    } finally {
      setRevoking(null);
    }
  };

  const expiryOptions = REGISTRATION_INVITE_EXPIRY_DAYS.map((days) => ({
    value: String(days),
    label: days === 1 ? labels.day : formatMessage(labels.days, { count: days }),
  }));
  const maxUseOptions = REGISTRATION_INVITE_MAX_USES.map((uses) => ({
    value: uses === null ? UNLIMITED : String(uses),
    label: uses === null ? labels.unlimited : String(uses),
  }));
  const statusLabels = { expired: labels.statusExpired, used_up: labels.statusUsedUp, revoked: labels.statusRevoked } as const;

  return (
    <div className="space-y-6">
      <p className="text-sm text-fg-secondary">{labels.intro}</p>
      {registrationOpen && <Alert tone="warning">{labels.registrationOpenNotice}</Alert>}

      <form onSubmit={handleCreate} className="space-y-4 rounded-xl border border-line-subtle bg-surface-sunken p-4">
        <h3 className="font-serif text-sm font-semibold text-heading">{labels.createTitle}</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={labels.note} value={note} onChange={setNote} placeholder={labels.notePlaceholder} hint={labels.noteHint} maxLength={REGISTRATION_INVITE_NOTE_MAX} />
          <TextField label={labels.campaignInvite} value={campaignInvite} onChange={setCampaignInvite} placeholder="XXXXX-XXXXX" hint={labels.campaignInviteHint} />
          <SelectField label={labels.expiry} value={expiryDays} options={expiryOptions} onChange={setExpiryDays} />
          <SelectField label={labels.maxUses} value={maxUses} options={maxUseOptions} onChange={setMaxUses} />
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <Button type="submit" variant="primary" icon="plus" busy={busy}>
          {labels.create}
        </Button>
      </form>

      {loadFailed && <Alert tone="danger">{labels.loadFailed}</Alert>}
      {invites && invites.length === 0 && <p className="text-sm text-fg-muted">{labels.empty}</p>}
      {invites && invites.length > 0 && (
        <ul className="space-y-3">
          {invites.map((invite) => {
            const status = registrationInviteStatus(invite);
            const active = status === 'active';
            return (
              <li key={invite.id} className="flex flex-col gap-3 rounded-xl border border-line-subtle realm-surface p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm text-fg break-all select-all">{origin}{registrationInvitePath(invite.code)}</span>
                    {!active && <Tag variant={status === 'revoked' ? 'danger' : 'neutral'}>{statusLabels[status]}</Tag>}
                  </div>
                  {invite.note && <p className="text-sm text-fg-secondary">{invite.note}</p>}
                  <p className="text-xs text-fg-muted">
                    {formatMessage(labels.expires, { date: dateFormat.format(new Date(invite.expiresAt)) })}
                    {' · '}
                    {invite.maxUses === null
                      ? formatMessage(labels.usesUnlimited, { used: invite.useCount })
                      : formatMessage(labels.uses, { used: invite.useCount, max: invite.maxUses })}
                  </p>
                  {invite.campaignTitle && <p className="text-xs text-fg-muted">{formatMessage(labels.campaign, { title: invite.campaignTitle })}</p>}
                  {invite.usernames.length > 0 && <p className="text-xs text-fg-muted">{formatMessage(labels.registered, { names: invite.usernames.join(', ') })}</p>}
                </div>
                {active && (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon="copy"
                      onClick={async () => {
                        const copied = await copyLink(invite.code);
                        showToast(copied ? labels.copied : labels.copyFailed, copied ? 'success' : 'warning');
                      }}
                    >
                      {labels.copy}
                    </Button>
                    <ConfirmButton
                      variant="danger"
                      size="sm"
                      icon="ban"
                      confirmLabel={labels.revokeConfirm}
                      busy={revoking === invite.id}
                      onConfirm={() => handleRevoke(invite.id)}
                    >
                      {labels.revoke}
                    </ConfirmButton>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
