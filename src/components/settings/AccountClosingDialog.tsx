/**
 * The warning before one's own account is deleted (plan
 * documentation/20261225_plan_account_deletion.md, section 8): the three days
 * to change one's mind, what is deleted, what happens to each own campaign
 * and who carries it on. Nothing in a campaign changes here: the server notes
 * who was chosen, and this browser sends the key to the secret notes along
 * for who lacks it. Where that can't be done, a second press asks for the
 * deletion all the same: the right to erasure comes first. The code beside
 * the password is asked for as on the page of a new password.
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
import { endMenuUse } from '../../lib/campaign/menuUseStore';
import { askForDeletion, CodeAskedError, fetchOwnCampaigns, mayDelete, wasRefused, type HeirKey, type OwnCampaign, type OwnCampaigns } from '../../lib/closing/client';
import { candidatesOf, heirKeyId, heirsShown, missingKeys, outcomeOf, type HeirKeys, type Heirs } from '../../lib/closing/heirs';
import { keyForHeir } from '../../lib/closing/heirKeys';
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

/** How often this page looks whether it can send a missing key along */
const KEYS_MS = 10_000;
const NOBODY = '';

/** Leaves like the entry "Log out": asking ended the session */
async function leave(message: string): Promise<void> {
  endMenuUse();
  await clearIdentitySession().catch(() => undefined);
  // Names the day and what to do until then
  queueToast(message, 'success', 20_000);
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = '/api/auth/logout';
  document.body.append(form);
  form.submit();
}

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
  const [loaded, setLoaded] = useState<OwnCampaigns | null>(null);
  const [heirs, setHeirs] = useState<Heirs>({});
  const [password, setPassword] = useState('');
  /** The code that is asked for; null when none is, or it was right already */
  const [asked, setAsked] = useState<'app' | 'mail' | null>(hasApp ? 'app' : null);
  const [proved, setProved] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Keys wrapped here; a new map with every change */
  const [keys, setKeys] = useState<HeirKeys>(new Map<string, HeirKey>());
  /** Why a key can't go along; null until this browser tried */
  const [blocked, setBlocked] = useState<'locked' | 'missing' | null>(null);
  /** Campaigns the member was told about before pressing again */
  const [told, setTold] = useState<readonly string[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** A code is on its way by mail: nothing went wrong */
  const [sent, setSent] = useState<string | null>(null);
  const active = useRef(true);
  const fields = useRef<HTMLDivElement>(null);
  /** The wish was sent, and the server has not said no: it may be noted */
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

  // Who was chosen and can't open the secret notes gets the key from here
  const missing = loaded ? missingKeys(loaded.campaigns, heirs, keys) : [];
  const waitsFor = missing.map(({ campaign, heir }) => heirKeyId(campaign.id, heir.id)).join(' ');
  const missingRef = useRef(missing);
  useEffect(() => {
    missingRef.current = missing;
  });
  useEffect(() => {
    if (!waitsFor) return;
    let current = true;
    let running = false;
    const attempt = async () => {
      if (running) return;
      running = true;
      try {
        const state = await loadIdentityState(userId);
        const found = new Map<string, HeirKey>();
        if (state.state === 'unlocked') {
          for (const { campaign, heir } of missingRef.current) {
            const key = await keyForHeir(campaign, heir, state.identity).catch((err: unknown) => {
              console.error('[closing] Wrapping the key for an heir failed:', err);
              return null;
            });
            if (key) found.set(heirKeyId(campaign.id, heir.id), key);
          }
        }
        if (!current) return;
        setBlocked(state.state === 'unlocked' ? 'missing' : 'locked');
        if (found.size > 0) setKeys((now) => new Map([...now, ...found]));
      } finally {
        running = false;
      }
    };
    void attempt();
    const timer = window.setInterval(() => void attempt(), KEYS_MS);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [waitsFor, userId]);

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
    // What stood on the page at the press
    const { campaigns, keptAt } = loaded;
    const shown = heirsShown(campaigns, heirs, keys);
    const open = missing.map(({ campaign }) => campaign.id);
    setBusy(true);
    setError(null);
    setSent(null);
    if (!proved) {
      try {
        await mayDelete(password, code);
        setProved(true);
      } catch (err) {
        return refuse(err, code !== '');
      }
    }
    if (open.some((id) => !told.includes(id))) {
      setTold(open);
      setBusy(false);
      return;
    }
    try {
      const before = unclear.current;
      unclear.current = true;
      let deletesAt: string;
      try {
        deletesAt = await askForDeletion(password, shown, keptAt);
      } catch (err) {
        unclear.current = !wasRefused(err, before);
        // Not as shown any more, or kept meanwhile: read all anew, and agree to that
        if (!unclear.current && err instanceof ServerMessageError && err.status === 409) {
          setAgreed(false);
          setTold([]);
          setKeys(new Map<string, HeirKey>());
          await load().catch(() => undefined);
        }
        throw err;
      }
      unclear.current = false;
      await leave(formatMessage(dictionary.closing.done, { date: new Date(deletesAt).toLocaleString(lang, { dateStyle: 'long', timeStyle: 'short' }) }));
    } catch (err) {
      console.error('[closing] Asking for the deletion failed:', err);
      if (!unclear.current) return refuse(err, false);
      setError(errors.unclear);
      setBusy(false);
    }
  };

  const close = () => {
    if (busy) return;
    if (unclear.current) showToast(errors.unclear, 'danger');
    unclear.current = false;
    onClose();
  };

  const campaignCard = (campaign: OwnCampaign) => {
    const outcome = outcomeOf(campaign, heirs);
    const candidates = candidatesOf(campaign);
    const lacksKey = missing.some((entry) => entry.campaign.id === campaign.id);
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
            ) : lacksKey && blocked ? (
              <Alert tone="warning">{formatMessage(blocked === 'locked' ? t.keyLocked : t.keyMissing, { name: nameOf(outcome.heir.name) })}</Alert>
            ) : (
              <p className="text-xs text-fg-secondary">{formatMessage(outcome.becomesDm ? t.playerText : t.dmText, { name: nameOf(outcome.heir.name) })}</p>
            )}
            {lacksKey && blocked === 'locked' && (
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
      onClose={close}
      closeLabel={t.cancel}
      footer={
        <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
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
          <Alert icon="hourglass" title={t.graceTitle}>
            {t.grace}
          </Alert>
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
          {error !== errors.unclear && missing.some(({ campaign }) => told.includes(campaign.id)) && <Alert tone="warning">{t.waiting}</Alert>}
          {sent && <Alert icon="mail">{sent}</Alert>}
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      </div>
    </Dialog>
  );
}
