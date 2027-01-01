/**
 * The warning before one's own account is deleted (plan
 * documentation/20261225_plan_account_deletion.md, section 8): what is
 * deleted, what happens to each own campaign and who carries it on. Nothing
 * changes before the last button. Then the password is checked, the chosen
 * members become Co-Owner and this browser hands them the key to the secret
 * notes. Where that isn't done yet, a second press deletes all the same: the
 * right to erasure comes first.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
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
import { deleteAccount, fetchOwnCampaigns, type OwnCampaign } from '../../lib/closing/client';
import { candidatesOf, heirChanges, missingKeys, outcomeOf, type Heirs } from '../../lib/closing/heirs';
import { loadIdentityState } from '../../lib/crypto/identity';
import { clearIdentitySession } from '../../lib/crypto/identitySession';
import { formatCount, formatMessage } from '../../lib/ui/format';
import { shownMessage } from '../../lib/ui/serverMessage';
import { queueToast } from '../../lib/ui/toast';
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

export default function AccountClosingDialog({ lang, userId, onClose }: { lang: Locale; userId: string; onClose: () => void }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.closing.dialog;
  const errors = dictionary.closing.errors;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [heirs, setHeirs] = useState<Heirs>({});
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  /** Campaigns the member was told about before pressing again */
  const [told, setTold] = useState<readonly string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(true);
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
  const settleHeirs = async (campaigns: OwnCampaign[]): Promise<OwnCampaign[] | null> => {
    const changes = heirChanges(campaigns, heirs);
    try {
      for (const { campaignId, heirId, becomesDm } of changes) {
        if (heirId && becomesDm) await changeMemberRole(campaignId, heirId, 'dm');
        await setDeputy(campaignId, heirId);
      }
    } catch (err) {
      console.error('[closing] Changing a Co-Owner failed:', err);
      // Some may be changed already, so the list shows how things stand now
      await load().catch(() => undefined);
      return null;
    }
    return changes.length > 0 ? (await load()).campaigns : campaigns;
  };

  const confirm = async () => {
    if (!loaded) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(password, true);
    } catch (err) {
      setError(shownMessage(err, errors.failed));
      setBusy(false);
      return;
    }
    try {
      let campaigns = await settleHeirs(loaded.campaigns);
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
      await deleteAccount(password);
      await leave(dictionary.closing.done);
    } catch (err) {
      console.error('[closing] Deleting the account failed:', err);
      setError(shownMessage(err, errors.failed));
      setBusy(false);
    }
  };

  const campaignCard = (campaign: OwnCampaign) => {
    const outcome = outcomeOf(campaign, heirs);
    const candidates = candidatesOf(campaign);
    const nameOf = (name: string) => name || dictionary.crowns.unnamed;
    return (
      <li key={campaign.id} className="space-y-2 rounded-xl border border-line-subtle p-3">
        <div>
          <p className="wrap-break-word font-semibold text-fg">{campaign.title}</p>
          <p className="text-xs text-fg-muted">{campaign.others.length === 0 ? t.onlyYou : formatCount(t.members, campaign.others.length + 1, lang)}</p>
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
              <Alert>{formatMessage(outcome.becomesDm ? t.playerText : t.dmText, { name: nameOf(outcome.heir.name) })}</Alert>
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
      icon="trash"
      iconClassName="text-danger"
      onClose={() => !busy && onClose()}
      closeLabel={t.cancel}
      footer={
        <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            {t.cancel}
          </Button>
          <Button size="sm" variant="danger" icon="trash" busy={busy} disabled={!ready} onClick={() => void confirm()}>
            {t.confirm}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert tone="warning">{t.warning}</Alert>
        <p className="text-sm text-fg-secondary">{t.what}</p>
        {loading && (
          <p className="flex items-center gap-2 text-sm text-fg-muted" role="status">
            <Icon name="loader" className="animate-spin" />
            {t.loading}
          </p>
        )}
        {loaded && loaded.campaigns.length > 0 && (
          <>
            <h3 className="font-serif text-base font-bold text-heading">{t.campaigns}</h3>
            <ul className="space-y-3">{loaded.campaigns.map(campaignCard)}</ul>
            <p className="text-sm text-fg-secondary">{t.invites}</p>
          </>
        )}
        {loaded && (
          <>
            {loaded.needsPassword && <TextField label={t.password} type="password" autoComplete="current-password" value={password} onChange={setPassword} disabled={busy} required />}
            <Checkbox checked={agreed} onChange={setAgreed} label={t.agree} disabled={busy} />
          </>
        )}
        {missing.some((id) => told.includes(id)) && <Alert tone="warning">{t.waiting}</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}
