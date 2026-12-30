/**
 * Admin area: registration links for the closed alpha (redesign, stage 11).
 * Create, copy and revoke links; see who registered through which link. The
 * form stands beside the list on wide screens; on phones it is a place of its own.
 */
import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmDialog from '../base/ConfirmDialog';
import { PlaceholderRows, LoadingNote } from '../base/Placeholder';
import SegmentedControl from '../base/SegmentedControl';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/admin';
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
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { useWide } from './useWide';
import AdminPlace from './AdminPlace';
import '../../styles/admin.css';
import { fetchWire, type ErrorFactory } from '../../lib/api/client';
import { arr, int, looseObject, nullable, obj, raw, str, type Parser } from '../../lib/api/wire';

type Labels = TranslationDictionary['admin']['registrationInvites'];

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

const linkOf = (code: string) => new URL(registrationInvitePath(code), window.location.origin).toString();

async function copyLink(code: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(linkOf(code));
    return true;
  } catch {
    return false;
  }
}

export default function RegistrationInvites({ lang, registrationOpen }: { lang: Locale; registrationOpen: boolean }) {
  const admin = getTranslations(lang).admin;
  const labels = admin.registrationInvites;
  const isWide = useWide();
  const [invites, setInvites] = useState<RegistrationInviteSummary[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const isSlow = useDelayedFlag(invites === null && !loadFailed);
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState('');
  const [expiryDays, setExpiryDays] = useState<number>(DEFAULT_REGISTRATION_INVITE_EXPIRY_DAYS);
  const [maxUses, setMaxUses] = useState<number | null>(1);
  const [campaignInvite, setCampaignInvite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<RegistrationInviteSummary | null>(null);
  const [revoking, setRevoking] = useState(false);
  /** The link the browser would not copy, to copy it by hand */
  const [byHand, setByHand] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const body = await fetchWire('/api/admin/registration-invites', undefined, looseObject({ invites: arr(inviteWire) }), inviteError);
      setInvites(body.invites);
      setLoadFailed(false);
    } catch (err) {
      console.error('[admin] Loading the registration links failed:', err instanceof Error ? err.name : 'unknown');
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async (code: string, done: string) => {
    const copied = await copyLink(code);
    setByHand(copied ? null : code);
    showToast(copied ? done : labels.copyFailed, copied ? 'success' : 'warning');
  };

  const create = async (event: SubmitEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const init = { method: 'POST', body: JSON.stringify({ note, expiryDays, maxUses, campaignInvite }) };
      const body = await fetchWire('/api/admin/registration-invites', init, looseObject({ code: str }), inviteError);
      await copy(body.code, labels.created);
      setNote('');
      setCampaignInvite('');
      setWriting(false);
      await load();
    } catch (err) {
      setError(errorText(labels, err instanceof InviteRequestError ? err.code : undefined));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setRevoking(true);
    try {
      await fetchWire('/api/admin/registration-invites', { method: 'DELETE', body: JSON.stringify({ id }) }, raw, inviteError);
      showToast(labels.revoked);
      setAsked(null);
      await load();
    } catch (err) {
      console.error('[admin] Revoking a registration link failed:', err instanceof Error ? err.name : 'unknown');
      showToast(labels.errors.revokeFailed, 'danger');
    } finally {
      setRevoking(false);
    }
  };

  const date = new Intl.DateTimeFormat(lang, { dateStyle: 'long' });
  const statusLabels = { expired: labels.statusExpired, used_up: labels.statusUsedUp, revoked: labels.statusRevoked } as const;

  const form = (
    <form onSubmit={create} className="space-y-4">
      <h2 className="hidden font-serif text-2xl text-heading lg:block">{labels.createTitle}</h2>
      <TextField label={labels.note} value={note} onChange={setNote} placeholder={labels.notePlaceholder} hint={labels.noteHint} maxLength={REGISTRATION_INVITE_NOTE_MAX} />
      <div>
        <p className="realm-field-label">{labels.expiry}</p>
        <SegmentedControl
          label={labels.expiry}
          value={expiryDays}
          onChange={setExpiryDays}
          options={REGISTRATION_INVITE_EXPIRY_DAYS.map((days) => ({ value: days, label: days === 1 ? labels.day : formatMessage(labels.days, { count: days }) }))}
        />
      </div>
      <div>
        <p className="realm-field-label">{labels.maxUses}</p>
        <SegmentedControl label={labels.maxUses} value={maxUses} onChange={setMaxUses} options={REGISTRATION_INVITE_MAX_USES.map((uses) => ({ value: uses, label: uses === null ? labels.unlimited : String(uses) }))} />
      </div>
      <TextField label={labels.campaignInvite} value={campaignInvite} onChange={setCampaignInvite} placeholder="XXXXX-XXXXX" hint={labels.campaignInviteHint} />
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="realm-admin__action">
        <Button type="submit" variant="primary" busy={busy}>
          {labels.create}
        </Button>
      </div>
    </form>
  );

  if (writing && !isWide)
    return (
      <AdminPlace title={labels.createTitle} sub={admin.tabs.invites} closeLabel={labels.back} onClose={() => setWriting(false)}>
        {form}
      </AdminPlace>
    );

  return (
    <div className="grid items-start gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <p className="text-xs">{labels.intro}</p>
        {registrationOpen && <Alert tone="warning">{labels.registrationOpenNotice}</Alert>}
        {byHand && (
          <label className="block space-y-1.5">
            <span className="realm-field-label">{labels.link}</span>
            <input className="realm-input realm-input--field" readOnly value={linkOf(byHand)} onFocus={(event) => event.target.select()} />
          </label>
        )}
        {loadFailed && (
          <Alert
            tone="danger"
            action={
              <Button size="sm" variant="ghost" onClick={() => void load()}>
                {admin.retry}
              </Button>
            }
          >
            {labels.loadFailed}
          </Alert>
        )}
        {invites === null && !loadFailed && (isSlow ? <LoadingNote>{labels.loading}</LoadingNote> : <PlaceholderRows count={4} />)}
        {invites?.length === 0 && <p className="text-sm text-fg-secondary">{labels.empty}</p>}
        {invites && invites.length > 0 && (
          <ul className="realm-surface realm-list-rule px-4 text-xs">
            {invites.map((invite) => {
              const status = registrationInviteStatus(invite);
              const uses = invite.maxUses === null ? formatMessage(labels.usesUnlimited, { used: invite.useCount }) : formatMessage(labels.uses, { used: invite.useCount, max: invite.maxUses });
              return (
                <li key={invite.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <strong className="min-w-0 font-serif text-lg leading-tight font-medium break-words">{invite.note || labels.noNote}</strong>
                    {status !== 'active' && <Tag variant="gold">{statusLabels[status]}</Tag>}
                  </div>
                  <p className="text-fg-secondary">{status === 'active' ? `${formatMessage(labels.expires, { date: date.format(new Date(invite.expiresAt)) })}, ${uses}` : uses}</p>
                  {invite.campaignTitle && <p className="break-words text-fg-secondary">{formatMessage(labels.campaign, { title: invite.campaignTitle })}</p>}
                  {invite.usernames.length > 0 && <p className="break-words text-fg-secondary">{formatMessage(labels.registered, { names: invite.usernames.map((name) => `@${name}`).join(', ') })}</p>}
                  {status === 'active' && (
                    <div className="flex flex-wrap gap-x-5">
                      <Button size="sm" variant="ghost" onClick={() => void copy(invite.code, labels.copied)}>
                        {labels.copy}
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => setAsked(invite)}>
                        {labels.revoke}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {isWide && form}
      {!isWide && (
        <div className="realm-admin__action">
          <Button variant="primary" onClick={() => setWriting(true)}>
            {labels.createTitle}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={asked !== null}
        title={labels.revokeTitle}
        label={labels.revokeBtn}
        keepLabel={admin.cancel}
        closeLabel={admin.close}
        busy={revoking}
        onConfirm={() => asked && void revoke(asked.id)}
        onClose={() => setAsked(null)}
      >
        {asked && formatMessage(labels.revokeText, { note: asked.note || labels.noNote })}
      </ConfirmDialog>
    </div>
  );
}
