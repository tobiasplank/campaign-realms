/**
 * Key status of a campaign in the workspace (plan section 6.3, phases 8a and 8c).
 *
 * With keys already unlocked in this tab it works silently: it creates
 * missing keys and rotates keys after a member left or lost a DM role (DM
 * roles), checks the member's own copies and delivers keys
 * to members still waiting. It only shows something when the member has to
 * act (unlock or set up encryption) or is still waiting for a key.
 */
import { useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, fetchCampaignKeyState, type CampaignKeys, type CampaignKeyState } from '../../../lib/campaign/keys';
import { showToast } from '../../../lib/ui/toast';

interface CampaignKeyStatusProps {
  lang: Locale;
  userId: string;
  campaignId: string;
}

type Labels = TranslationDictionary['campaignKeys']['status'];

/** Why a locked member should unlock now, if at all */
type Reason = 'create' | 'rotate' | 'deliver' | 'receive' | null;

function reasonFor(state: CampaignKeyState): Reason {
  if (state.isDm && (state.versions.campaign === 0 || state.versions.dm === 0)) return 'create';
  if (state.isDm && (state.rotation.campaign || state.rotation.dm)) return 'rotate';
  if (state.recipients.length > 0) return 'deliver';
  if (!state.own.campaign) return 'receive';
  return null;
}

function Runner({ campaignId, identity, labels }: { campaignId: string; identity: Identity; labels: Labels }) {
  const [result, setResult] = useState<CampaignKeys | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    ensureCampaignKeys(campaignId, identity)
      .then((keys) => {
        if (!active) return;
        setResult(keys);
        // Completed background work is feedback, not a lasting status.
        if (keys.rotated.length > 0) showToast(labels.rotated);
        if (keys.delivered > 0) showToast(formatMessage(labels.delivered, { count: keys.delivered }));
      })
      .catch((err) => {
        console.error('[campaign-keys] Key check failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity]);

  if (failed) return <Alert tone="danger">{labels.failed}</Alert>;
  if (!result) return null;
  return (
    <>
      {result.waiting.length > 0 && <Alert tone="info">{labels.waiting}</Alert>}
    </>
  );
}

export default function CampaignKeyStatus({ lang, userId, campaignId }: CampaignKeyStatusProps) {
  const dictionary = getTranslations(lang);
  const labels = dictionary.campaignKeys.status;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [reason, setReason] = useState<Reason>(null);
  const [unlocking, setUnlocking] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const state = await loadIdentityState(userId);
        if (!active) return;
        if (state.state === 'unlocked') {
          setIdentity(state.identity);
          return;
        }
        const keyState = await fetchCampaignKeyState(campaignId);
        if (active) setReason(reasonFor(keyState));
      } catch (err) {
        console.error('[campaign-keys] Loading the key state failed:', err);
      }
    })();
    return () => {
      active = false;
    };
  }, [userId, campaignId]);

  if (identity) {
    return (
      <div className="mb-6 space-y-3 empty:hidden">
        <Runner campaignId={campaignId} identity={identity} labels={labels} />
      </div>
    );
  }
  if (!reason) return null;

  return (
    <div className="mb-6 space-y-3">
      {unlocking ? (
        <IdentityGate userId={userId} labels={dictionary.identity} compact>
          {(unlocked) => <Runner campaignId={campaignId} identity={unlocked} labels={labels} />}
        </IdentityGate>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-line-accent bg-surface">
          <p className="text-sm text-fg-secondary max-w-2xl">{labels.reasons[reason]}</p>
          <Button variant="primary" size="sm" icon="lock-open" onClick={() => setUnlocking(true)}>
            {labels.unlock}
          </Button>
        </div>
      )}
    </div>
  );
}
