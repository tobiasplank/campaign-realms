/**
 * Key fingerprints of the campaign members (phase 12, plan section 6.4
 * item 5), beside the member lists; phones open them in a window. Every member can compare fingerprints with everyone else and
 * accept keys that changed. Pins and comparisons stay in this browser
 * (keyTrust.ts); DM clients hand no keys to members whose keys changed.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon, { type IconName } from '../../base/Icon';
import UnlockNotice from '../../identity/UnlockNotice';
import FingerprintDisplay from '../../identity/FingerprintDisplay';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/identity';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { fingerprintGroups, hasFullKeys, keyFingerprint, type PublicIdentityKeys } from '../../../lib/crypto/fingerprint';
import { keyTrust, type TrustStatus } from '../../../lib/crypto/keyTrust';
import { fetchMemberKeys, type MemberKeys } from '../../../lib/campaign/memberKeys';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { onIdentityUnlocked } from '../../../lib/realtime/events';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { compareLabels } from '../../../lib/ui/collate';
import '../../../styles/campaign.css';
import '../../../styles/party.css';

interface KeyFingerprintsProps {
  lang: Locale;
  userId: string;
  campaignId: string;
}

interface Row extends MemberKeys {
  status: TrustStatus | 'no-keys';
}

const STATUS_ROWS = {
  verified: { icon: 'check', text: 'verified', danger: false },
  changed: { icon: 'warning', text: 'changed', danger: true },
  unverified: { icon: 'key', text: 'unverified', danger: false },
  'no-keys': { icon: 'user', text: 'noKeys', danger: false },
} as const satisfies Record<Row['status'], { icon: IconName; text: 'verified' | 'changed' | 'unverified' | 'noKeys'; danger: boolean }>;

const LIVE_TABLES = ['campaign_members'] as const;

export default function KeyFingerprints({ lang, userId, campaignId }: KeyFingerprintsProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.fingerprints;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  useRealtime(campaignId, LIVE_TABLES, () => setRun((count) => count + 1));

  useEffect(() => {
    let active = true;
    fetchMemberKeys(campaignId)
      .then((members) => {
        if (!active) return;
        const trust = keyTrust(userId);
        setRows(
          members
            .map((member) => ({ ...member, status: member.publicKeys ? trust.observe(member.userId, member.publicKeys) : ('no-keys' as const) }))
            .sort((a, b) => Number(b.userId === userId) - Number(a.userId === userId) || compareLabels(a.name, b.name, lang)),
        );
        setFailed(false);
      })
      .catch((err) => {
        console.error('[fingerprints] Loading member keys failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the language is fixed for the page
  }, [campaignId, userId, run]);

  // Own keys come from the unlocked vault, never from the server's list.
  const checkIdentity = useCallback(() => {
    void loadIdentityState(userId).then((state) => {
      if (state.state === 'unlocked') setIdentity(state.identity);
    });
  }, [userId]);
  useEffect(() => {
    checkIdentity();
    return onIdentityUnlocked(checkIdentity);
  }, [checkIdentity]);

  const digits = useDigits(userId, identity && hasFullKeys(identity.publicKeys) ? identity.publicKeys : null);
  // The key status warning links here; phones open the window at once
  const [shown, setShown] = useState(() => new URLSearchParams(window.location.search).get('tab') === 'fingerprints' && window.matchMedia('(max-width: 63.99rem)').matches);

  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!rows) return null;
  const others = rows.filter((row) => row.userId !== userId);
  const changed = others.filter((row) => row.status === 'changed');
  const verified = others.filter((row) => row.status === 'verified');
  const compared = verified.length + others.filter((row) => row.status === 'no-keys').length;
  const detail = others.find((row) => row.userId === opened) ?? null;
  const open = others.length - compared;

  const list = (
    <div className="space-y-4">
      <p className="text-sm">{t.text}</p>
      {digits ? (
        <div>
          <FingerprintDisplay digits={digits} label={t.yours} />
          <Button size="sm" variant="ghost" icon="copy" className="-ml-2.5" onClick={() => void navigator.clipboard.writeText(fingerprintGroups(digits).join(' ')).then(() => showToast(t.copied))}>
            {t.copyYours}
          </Button>
        </div>
      ) : (
        <UnlockNotice labels={dictionary.identity} text={t.unlock} />
      )}
      {changed.length > 0 && <Alert tone="warning">{formatMessage(t.changedAlert, { names: new Intl.ListFormat(lang).format(changed.map((row) => row.name)) })}</Alert>}
      {others.length > 0 && (
        <ul className="realm-surface realm-list-rule">
          {others.map((row) => (
            <StatusRow key={row.userId} {...STATUS_ROWS[row.status]} name={row.name} status={t[STATUS_ROWS[row.status].text]}>
              {row.publicKeys && (
                <Button size="sm" variant="ghost" aria-haspopup="dialog" aria-label={formatMessage(row.status === 'verified' ? t.lookLabel : t.compareLabel, { name: row.name })} onClick={() => setOpened(row.userId)}>
                  {row.status === 'changed' || row.status === 'verified' ? t.look : t.compare}
                </Button>
              )}
            </StatusRow>
          ))}
        </ul>
      )}
      <p className="text-2xs text-fg-secondary">{t.deviceNote}</p>
    </div>
  );

  return (
    <>
      <section className="realm-members__keys max-lg:hidden" aria-labelledby="key-fingerprints">
        <h2 id="key-fingerprints" className="realm-section-title">
          {t.title}
        </h2>
        {list}
      </section>
      <div className="lg:hidden">
        <button type="button" className="realm-surface realm-waiting realm-waiting--link" aria-haspopup="dialog" onClick={() => setShown(true)}>
          <Icon name="key" className="text-xl text-fg-secondary" />
          <span className="min-w-0 flex-1 text-sm">
            <strong className="block">{t.compareAll}</strong>
            <span className="block text-xs text-fg-secondary">{changed.length > 0 ? t.changed : open === 0 ? t.allCompared : open === 1 ? t.oneOpen : formatMessage(t.open, { count: open })}</span>
          </span>
          <Icon name="chevron-right" />
        </button>
      </div>
      {shown && !detail && (
        <Dialog open title={t.title} onClose={() => setShown(false)} closeLabel={dictionary.ui.close}>
          {list}
        </Dialog>
      )}
      {detail && detail.publicKeys && (
        <CompareDialog
          member={{ ...detail, publicKeys: detail.publicKeys }}
          mine={digits}
          userId={userId}
          campaignId={campaignId}
          identity={identity}
          onClose={() => setOpened(null)}
          onChanged={() => setRun((count) => count + 1)}
          lang={lang}
        />
      )}
    </>
  );
}

/** The fingerprint of someone's keys; null until it is computed, or without keys */
function useDigits(userId: string, keys: Required<PublicIdentityKeys> | null): string | null {
  const [digits, setDigits] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setDigits(null);
    if (keys)
      keyFingerprint(userId, keys)
        .then((next) => active && setDigits(next))
        .catch((err) => console.error('[fingerprints] Computing a fingerprint failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [userId, keys]);
  return digits;
}

function StatusRow({ icon, name, status, danger = false, children }: { icon: IconName; name: string; status: string; danger?: boolean; children?: ReactNode }) {
  return (
    <li className="realm-waiting">
      <Icon name={icon} className="shrink-0 text-xl text-fg-secondary" />
      <span className="min-w-0 flex-1 text-sm">
        <strong className="block">{name}</strong>
        <span className={`block text-xs ${danger ? 'text-danger' : 'text-fg-secondary'}`}>{status}</span>
      </span>
      {children}
    </li>
  );
}

function CompareDialog({
  member,
  mine,
  userId,
  campaignId,
  identity,
  onClose,
  onChanged,
  lang,
}: {
  member: Row & { publicKeys: NonNullable<Row['publicKeys']> };
  /** The reader's own fingerprint; null while the keys are locked */
  mine: string | null;
  userId: string;
  campaignId: string;
  identity: Identity | null;
  onClose: () => void;
  onChanged: () => void;
  lang: Locale;
}) {
  const dictionary = getTranslations(lang);
  const t = dictionary.fingerprints;
  const theirs = useDigits(member.userId, member.publicKeys);

  const confirm = (verified: boolean) => {
    const trust = keyTrust(userId);
    if (verified) trust.markVerified(member.userId, member.publicKeys);
    else trust.acceptChange(member.userId, member.publicKeys);
    showToast(formatMessage(verified ? t.markedVerified : t.acceptedChange, { name: member.name }));
    // A DM client hands the campaign keys on right away once the change is accepted.
    if (member.status === 'changed' && identity) void ensureCampaignKeys(campaignId, identity).catch((err) => console.error('[fingerprints] Handing on keys failed:', err));
    onChanged();
    onClose();
  };

  return (
    <Dialog open size="sm" title={formatMessage(t.compareWith, { name: member.name })} description={member.status === 'changed' ? t.changed : undefined} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-5 pb-3">
        {member.status === 'changed' && <Alert tone="warning">{formatMessage(t.changedText, { name: member.name })}</Alert>}
        <p className="text-sm">{formatMessage(t.howTo, { name: member.name })}</p>
        {theirs && <FingerprintDisplay digits={theirs} label={formatMessage(t.theirs, { name: member.name })} heading />}
        {mine ? <FingerprintDisplay digits={mine} label={t.yours} heading /> : <UnlockNotice labels={dictionary.identity} text={t.unlock} />}
        <p className="text-xs text-fg-secondary">{t.deviceNote}</p>
        <div className="flex flex-col items-center gap-1">
          {member.status !== 'verified' && (
            <Button variant="primary" className="w-full max-w-80" disabled={!theirs || !mine} onClick={() => confirm(true)}>
              {t.markVerified}
            </Button>
          )}
          {member.status === 'changed' && (
            <Button variant="ghost" onClick={() => confirm(false)}>
              {t.acceptChange}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
