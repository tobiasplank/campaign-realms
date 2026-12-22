/**
 * Key fingerprints of the campaign members (phase 12, plan section 6.4
 * item 5). Every member can compare fingerprints with everyone else and
 * accept keys that changed. Pins and comparisons stay in this browser
 * (keyTrust.ts); DM clients hand no keys to members whose keys changed.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import Tag from '../../base/Tag';
import IdentityGate from '../../identity/IdentityGate';
import FingerprintDisplay from '../../identity/FingerprintDisplay';
import { getTranslations, type Locale } from '../../../i18n';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { hasFullKeys, keyFingerprint } from '../../../lib/crypto/fingerprint';
import { keyTrust, type TrustStatus } from '../../../lib/crypto/keyTrust';
import { fetchMemberKeys, type MemberKeys } from '../../../lib/campaign/memberKeys';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { onIdentityUnlocked } from '../../../lib/realtime/events';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { compareLabels } from '../../../lib/ui/collate';
import { shownRole } from '../../../lib/campaign/roles';

interface KeyFingerprintsProps {
  lang: Locale;
  userId: string;
  campaignId: string;
}

interface Row extends MemberKeys {
  status: TrustStatus | 'no-keys';
}

const LIVE_TABLES = ['campaign_members'] as const;

/** Anchor of the section, linked from the key status warning */
export const KEY_FINGERPRINTS_ANCHOR = 'key-fingerprints';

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

  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!rows) return null;
  const changed = rows.filter((row) => row.status === 'changed');
  const detail = rows.find((row) => row.userId === opened) ?? null;
  const statusText = (row: Row) =>
    row.userId === userId ? null : row.status === 'verified' ? t.verified : row.status === 'unverified' ? t.unverified : row.status === 'no-keys' ? t.noKeys : null;

  return (
    <section id={KEY_FINGERPRINTS_ANCHOR} className="p-5 rounded-xl border border-line realm-surface space-y-3" aria-labelledby={`${KEY_FINGERPRINTS_ANCHOR}-title`}>
      <h3 id={`${KEY_FINGERPRINTS_ANCHOR}-title`} className="flex items-center gap-2 font-serif font-bold text-heading">
        <Icon name="fingerprint" className="text-accent" />
        {t.title}
      </h3>
      <p className="text-xs text-fg-muted max-w-3xl">{t.text}</p>
      {changed.length > 0 && <Alert tone="warning">{formatMessage(t.changedAlert, { names: changed.map((row) => row.name).join(', ') })}</Alert>}
      <ul className="divide-y divide-line-subtle">
        {rows.map((row) => (
          <li key={row.userId} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <span className="block text-sm font-semibold text-fg truncate">
                {row.name}
                {row.userId === userId && <span className="font-normal text-fg-muted"> ({t.you})</span>}
              </span>
              <span className="block text-2xs text-fg-muted">
                {[row.role ? dictionary.roles[shownRole(row.role)] : null, statusText(row)].filter(Boolean).join(' · ')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {row.status === 'changed' && <Tag variant="danger">{t.changed}</Tag>}
              {row.userId !== userId && row.publicKeys && (
                <Button size="sm" variant="secondary" icon="fingerprint" aria-label={formatMessage(t.compareLabel, { name: row.name })} onClick={() => setOpened(row.userId)}>
                  {t.compare}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-2xs text-fg-faint">{t.deviceNote}</p>
      {detail && detail.publicKeys && (
        <CompareDrawer
          member={{ ...detail, publicKeys: detail.publicKeys }}
          userId={userId}
          campaignId={campaignId}
          identity={identity}
          onIdentity={setIdentity}
          onClose={() => setOpened(null)}
          onChanged={() => setRun((count) => count + 1)}
          lang={lang}
        />
      )}
    </section>
  );
}

function CompareDrawer({
  member,
  userId,
  campaignId,
  identity,
  onIdentity,
  onClose,
  onChanged,
  lang,
}: {
  member: Row & { publicKeys: NonNullable<Row['publicKeys']> };
  userId: string;
  campaignId: string;
  identity: Identity | null;
  onIdentity: (identity: Identity) => void;
  onClose: () => void;
  onChanged: () => void;
  lang: Locale;
}) {
  const dictionary = getTranslations(lang);
  const t = dictionary.fingerprints;
  const [theirs, setTheirs] = useState<string | null>(null);
  const [mine, setMine] = useState<string | null>(null);

  useEffect(() => {
    void keyFingerprint(member.userId, member.publicKeys).then(setTheirs);
  }, [member]);
  useEffect(() => {
    if (identity && hasFullKeys(identity.publicKeys)) void keyFingerprint(userId, identity.publicKeys).then(setMine);
  }, [identity, userId]);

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
    <DetailDrawer
      open
      title={formatMessage(t.theirs, { name: member.name })}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          {member.status === 'changed' && (
            <Button size="sm" variant="secondary" onClick={() => confirm(false)}>
              {t.acceptChange}
            </Button>
          )}
          {member.status !== 'verified' && (
            <Button size="sm" variant="primary" icon="check" disabled={!theirs || !mine} onClick={() => confirm(true)}>
              {t.markVerified}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        {member.status === 'changed' && <Alert tone="warning">{formatMessage(t.changedText, { name: member.name })}</Alert>}
        <p className="text-sm text-fg-secondary">{formatMessage(t.howTo, { name: member.name })}</p>
        {theirs && <FingerprintDisplay digits={theirs} label={formatMessage(t.theirs, { name: member.name })} />}
        {mine ? (
          <FingerprintDisplay digits={mine} label={t.yours} />
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-fg-muted">{t.unlock}</p>
            <IdentityGate userId={userId} labels={dictionary.identity} compact>
              {(unlocked) => <ReportIdentity identity={unlocked} onIdentity={onIdentity} />}
            </IdentityGate>
          </div>
        )}
      </div>
    </DetailDrawer>
  );
}

/** Hands the identity unlocked inside the drawer to the section */
function ReportIdentity({ identity, onIdentity }: { identity: Identity; onIdentity: (identity: Identity) => void }) {
  useEffect(() => onIdentity(identity), [identity, onIdentity]);
  return null;
}
