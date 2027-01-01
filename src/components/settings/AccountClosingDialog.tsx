/**
 * The warning before one's own account is deleted (plan
 * documentation/20261225_plan_account_deletion.md, section 8): what is
 * deleted, what happens to each own campaign and who carries it on. Nothing
 * changes before the last button. Then the password is checked, the chosen
 * members become Co-Owner and this browser hands them the key to the secret
 * notes. Where that isn't done yet, a second press deletes all the same: the
 * right to erasure comes first. Who closes the dialog then keeps the account,
 * and the Co-Owners and DMs go back to what they were. The code beside the
 * password is asked for as on the page of a new password.
 */
import '../../styles/settings.css';
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import CodeField from '../base/CodeField';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/closing';
import '../../i18n/parts/crowns';
import '../../i18n/parts/identity';
import { changeMemberRole, setDeputy } from '../../lib/campaign/crowns';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { endMenuUse } from '../../lib/campaign/menuUseStore';
import { CodeAskedError, deleteAccount, fetchOwnCampaigns, wasRefused, type OwnCampaign } from '../../lib/closing/client';
import { candidatesOf, heirsShown, missingKeys, outcomeOf, settleHeirs, takeBack, type HeirActions, type HeirUndo, type Heirs } from '../../lib/closing/heirs';
import { loadIdentityState } from '../../lib/crypto/identity';
import { clearIdentitySession } from '../../lib/crypto/identitySession';
import { refuseCode } from '../../lib/ui/codeField';
import { fieldText } from '../../lib/ui/fieldText';
import { formatCount, formatMessage } from '../../lib/ui/format';
import { ServerMessageError, shownMessage } from '../../lib/ui/serverMessage';
import { scrollBehavior } from '../../lib/ui/motion';
import { queueToast, showToast } from '../../lib/ui/toast';
import { openUnlockStep } from '../../lib/ui/unlockStep';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';

/** How often this page tries to hand over a missing key */
const HANDOVER_MS = 10_000;
const NOBODY = '';

interface Loaded {
  campaigns: OwnCampaign[];
  needsPassword: boolean;
}

/** Lets this browser hand the keys of these campaigns to their DMs; false while the vault is locked */
async function handOver(userId: string, campaignIds: readonly string[]): Promise<boolean> {
  const state = await loadIdentityState(userId);
  if (state.state !== 'unlocked') return false;
  for (const id of campaignIds) await ensureCampaignKeys(id, state.identity).catch((err: unknown) => console.error('[closing] Handing the keys over failed:', err));
  return true;
}

/** Leaves like the entry "Log out": the session of a closed account can do nothing else */
async function leave(message: string): Promise<void> {
  endMenuUse();
  await clearIdentitySession().catch(() => undefined);
  queueToast(message);
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = '/api/auth/logout';
  document.body.append(form);
  form.submit();
}

const ACTIONS: HeirActions = { changeRole: changeMemberRole, setDeputy };

interface AccountClosingDialogProps {
  lang: Locale;
  userId: string;
  /** The account has an authenticator app; the others get a code by mail */
  hasApp: boolean;
  codeLabels: ComponentProps<typeof CodeField>['labels'];
  onClose: () => void;
}

export default function AccountClosingDialog({ lang, userId, hasApp, codeLabels, onClose }: AccountClosingDialogProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.closing.dialog;
  const errors = dictionary.closing.errors;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [heirs, setHeirs] = useState<Heirs>({});
  const [password, setPassword] = useState('');
  /** The code that is asked for; null when none is, or it was right already */
  const [asked, setAsked] = useState<'app' | 'mail' | null>(hasApp ? 'app' : null);
  const [proved, setProved] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  /** Campaigns the member was told about before pressing again */
  const [told, setTold] = useState<readonly string[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** A code is on its way by mail: nothing went wrong */
  const [sent, setSent] = useState<string | null>(null);
  const active = useRef(true);
  const fields = useRef<HTMLDivElement>(null);
  const undos = useRef<HeirUndo[]>([]);
  /** The deletion was sent, and the server has not said no: it may have begun */
  const unclear = useRef(false);
  const loading = useDelayedFlag(loaded === null && error === null);

  const load = useCallback(async () => {
    const next = await fetchOwnCampaigns();
    if (active.current) setLoaded(next);
    return next;
  }, []);

  useEffect(() => {
    active.current = true;
    load().catch((err: unknown) => {
      console.error('[closing] Loading the own campaigns failed:', err);
      if (active.current) setError(shownMessage(err, errors.loadFailed));
    });
    return () => {
      active.current = false;
    };
  }, [load, errors.loadFailed]);

  // The field for a mailed code comes late, and on a phone below what is seen
  useEffect(() => {
    if (!sent) return;
    const input = fields.current?.querySelector<HTMLElement>('[data-code-input]');
    input?.focus({ preventScroll: true });
    input?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
  }, [sent]);

  // While a Co-Owner lacks the key, this page goes on handing it over
  const missing = loaded ? missingKeys(loaded.campaigns, heirs) : [];
  const waitsFor = missing.join(' ');
  useEffect(() => {
    if (!waitsFor || busy) return;
    let current = true;
    let running = false;
    const attempt = async () => {
      if (running) return;
      running = true;
      try {
        const open = await handOver(userId, waitsFor.split(' '));
        if (current) setLocked(!open);
        if (open) await load();
      } catch (err) {
        console.error('[closing] Handing the keys over failed:', err);
      } finally {
        running = false;
      }
    };
    void attempt();
    const timer = window.setInterval(() => void attempt(), HANDOVER_MS);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [waitsFor, busy, userId, load]);

  /** The campaigns with their new Co-Owners, null when one could not be changed */
  const settle = async (campaigns: OwnCampaign[]): Promise<OwnCampaign[] | null> => {
    let changed: boolean;
    try {
      changed = await settleHeirs(campaigns, heirs, undos.current, ACTIONS);
    } catch (err) {
      console.error('[closing] Changing a Co-Owner failed:', err);
      // Some may be changed already, so the list shows how things stand now
      await load().catch(() => undefined);
      return null;
    }
    return changed ? (await load()).campaigns : campaigns;
  };

  /** Says what went wrong, and asks for the code the server wants */
  const refuse = (err: unknown, sentCode: boolean) => {
    const text = shownMessage(err, errors.failed);
    if (err instanceof CodeAskedError && err.factor === 'mail' && !sentCode) setSent(text);
    else setError(text);
    setBusy(false);
    if (!(err instanceof CodeAskedError)) return;
    setProved(false);
    setAsked(err.factor);
    const input = fields.current?.querySelector('[data-code-input]');
    if (sentCode && input) refuseCode(input.id);
  };

  const confirm = async () => {
    if (!loaded) return;
    const code = asked && !proved && fields.current ? fieldText(fields.current, 'code') : '';
    if (asked && !proved && !code) return setError(asked === 'mail' ? errors.codeSent : errors.codeRequired);
    // What stood on the page at the press, not what a later load says
    const shown = heirsShown(loaded.campaigns, heirs);
    setBusy(true);
    setError(null);
    setSent(null);
    if (!proved) {
      try {
        await deleteAccount(password, code);
        setProved(true);
      } catch (err) {
        return refuse(err, code !== '');
      }
    }
    try {
      let campaigns = await settle(loaded.campaigns);
      if (!campaigns) {
        setError(t.deputyFailed);
        setBusy(false);
        return;
      }
      let open = missingKeys(campaigns, heirs);
      if (open.length > 0) {
        setLocked(!(await handOver(userId, open)));
        campaigns = (await load()).campaigns;
        open = missingKeys(campaigns, heirs);
      }
      if (open.some((id) => !told.includes(id))) {
        setTold(open);
        setBusy(false);
        return;
      }
      const before = unclear.current;
      unclear.current = true;
      try {
        await deleteAccount(password, '', shown);
      } catch (err) {
        unclear.current = !wasRefused(err, before);
        // The campaigns are not as shown: read them anew, and agree to that
        if (!unclear.current && err instanceof ServerMessageError && err.status === 409) {
          setAgreed(false);
          setTold([]);
          await load().catch(() => undefined);
        }
        throw err;
      }
      unclear.current = false;
      undos.current = [];
      await leave(dictionary.closing.done);
    } catch (err) {
      console.error('[closing] Deleting the account failed:', err);
      if (!unclear.current) return refuse(err, false);
      setError(errors.unclear);
      setBusy(false);
    }
  };

  const close = (unloading = false) => {
    // A page that closes on a deletion that may have begun says nothing against it
    if (busy || (unloading && unclear.current)) return;
    const open = undos.current;
    undos.current = [];
    const mayBeDeleted = unclear.current;
    unclear.current = false;
    // The server takes a role back only while nothing was deleted, and deletes only with the heirs it was told
    if (open.length > 0) {
      takeBack(open, ACTIONS, unloading).then(
        () => unloading || mayBeDeleted || showToast(t.takenBack),
        (err: unknown) => {
          console.error('[closing] Taking a Co-Owner back failed:', err);
          if (!unloading && !mayBeDeleted) showToast(t.notTakenBack, 'danger');
        },
      );
    }
    if (mayBeDeleted) showToast(errors.unclear, 'danger');
    onClose();
  };
  // Closing the page is a no as well. A page that comes back from the browser's memory starts again without the dialog.
  const closeNow = useRef(close);
  useEffect(() => {
    closeNow.current = close;
  });
  useEffect(() => {
    const unload = () => closeNow.current(true);
    window.addEventListener('pagehide', unload);
    return () => window.removeEventListener('pagehide', unload);
  }, []);

  const campaignCard = (campaign: OwnCampaign) => {
    const outcome = outcomeOf(campaign, heirs);
    const candidates = candidatesOf(campaign);
    const nameOf = (name: string) => name || dictionary.crowns.unnamed;
    return (
      <li key={campaign.id} className="realm-surface space-y-3 p-4">
        <div className="flex items-center gap-3">
          {campaign.picture && <img src={campaign.picture} alt="" className="realm-picture-rows__picture object-cover" />}
          <div className="min-w-0">
            <p className="wrap-break-word font-serif text-xl font-medium leading-tight text-heading">{campaign.title}</p>
            <p className="text-xs text-fg-muted">{campaign.others.length === 0 ? t.onlyYou : formatCount(t.members, campaign.others.length + 1, lang)}</p>
          </div>
        </div>
        {outcome.kind === 'alone' ? (
          <p className="text-sm text-fg-secondary">{t.aloneText}</p>
        ) : (
          <>
            <SelectField
              label={t.coOwner}
              value={outcome.kind === 'heir' ? outcome.heir.id : NOBODY}
              options={[{ value: NOBODY, label: t.nobody }, ...candidates.map((member) => ({ value: member.id, label: formatMessage(member.role === 'dm' ? t.optionDm : t.optionPlayer, { name: nameOf(member.name) }) }))]}
              onChange={(id) => setHeirs({ ...heirs, [campaign.id]: id || null })}
              disabled={busy}
            />
            {outcome.kind === 'nobody' ? (
              <Alert tone="warning">{t.nobodyText}</Alert>
            ) : outcome.missing ? (
              <Alert tone="warning">{formatMessage(locked ? t.keyLocked : t.keyMissing, { name: nameOf(outcome.heir.name) })}</Alert>
            ) : (
              <p className="text-xs text-fg-secondary">{formatMessage(outcome.becomesDm ? t.playerText : t.dmText, { name: nameOf(outcome.heir.name) })}</p>
            )}
            {outcome.kind === 'heir' && outcome.missing && locked && (
              <Button size="sm" variant="secondary" icon="lock-open" onClick={openUnlockStep} data-unlock-step>
                {dictionary.identity.unlockButton}
              </Button>
            )}
          </>
        )}
      </li>
    );
  };

  const ready = loaded !== null && agreed && (!loaded.needsPassword || password !== '');
  return (
    <Dialog
      open
      size="lg"
      title={t.title}
      onClose={() => close()}
      closeLabel={t.cancel}
      footer={
        <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => close()}>
            {t.cancel}
          </Button>
          <Button size="sm" variant="danger" icon="trash" busy={busy} disabled={!ready} onClick={() => void confirm()}>
            {t.confirm}
          </Button>
        </>
      }
    >
      <div ref={fields} className="realm-closing">
        <div className="realm-closing__what space-y-3">
          <p className="font-semibold text-fg">{t.warning}</p>
          <p>{t.what}</p>
        </div>
        {loading && (
          <p className="flex items-center gap-2 text-sm text-fg-muted" role="status">
            <Icon name="loader" className="animate-spin" />
            {t.loading}
          </p>
        )}
        {loaded && loaded.campaigns.length > 0 && (
          <section className="realm-closing__campaigns space-y-3">
            <h3 className="font-serif text-xl font-medium text-heading">{t.campaigns}</h3>
            <ul className="space-y-3">{loaded.campaigns.map(campaignCard)}</ul>
            <p className="text-xs text-fg-secondary">{t.invites}</p>
          </section>
        )}
        <div className="realm-closing__proof space-y-4">
          {loaded && (
            <>
              {loaded.needsPassword && <TextField label={t.password} type="password" autoComplete="current-password" value={password} onChange={setPassword} disabled={busy} required />}
              {asked && !proved && <CodeField key={asked} field="code" shape={asked} labels={codeLabels} hint={asked === 'mail' ? t.mailHint : undefined} />}
              <Checkbox checked={agreed} onChange={setAgreed} label={t.agree} disabled={busy} />
            </>
          )}
          {/* Says that the account is still there, which nobody knows after a broken connection */}
          {error !== errors.unclear && missing.some((id) => told.includes(id)) && <Alert tone="warning">{t.waiting}</Alert>}
          {sent && <Alert icon="mail">{sent}</Alert>}
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      </div>
    </Dialog>
  );
}
