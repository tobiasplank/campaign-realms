/**
 * Key status of a campaign in the workspace (plan section 6.3, phases 8a and 8c).
 *
 * With keys already unlocked in this tab it works silently: it creates
 * missing keys and rotates keys after a member left or lost a DM role (DM
 * roles), checks the member's own copies and delivers keys
 * to members still waiting. It only shows something when the member has to
 * act (unlock or set up encryption) or is still waiting for a key.
 */
import { useEffect, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, fetchCampaignKeyState, type CampaignKeys, type CampaignKeyState } from '../../../lib/campaign/keys';
import { showToast } from '../../../lib/ui/toast';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { notifyCampaignKeysChanged, onIdentityUnlocked } from '../../../lib/realtime/events';
import { reconcileWikiAudiences } from '../../../lib/wiki/store';
import { reconcileQuestAudiences } from '../../../lib/quests';
import { reconcileFragmentAudiences } from '../../../lib/textFragments';
import { reconcileShopAudiences } from '../../../lib/shops';
import { reconcileUnlocks } from '../../../lib/campaignContent/unlocks';
import { campaignPlayersPath } from '../../../lib/campaign/dashboard';

interface CampaignKeyStatusProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** For the link to the fingerprints on the players page */
  campaignPublicId: string;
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

const KEY_TABLES = ['campaign_keys', 'campaign_members', 'campaigns'] as const;

/** True when this run made keys usable that weren't before (received or rotated). */
function keysChanged(before: CampaignKeys | null, after: CampaignKeys): boolean {
  if (!before) return false;
  if (after.rotated.length > 0) return true;
  return (['campaign', 'dm'] as const).some((kind) => after.keys[kind]?.version !== before.keys[kind]?.version);
}

const UNLOCK_TABLES = ['campaign_party_members', 'characters', 'campaign_content'] as const;

/**
 * DM roles only (phase 10b): content unlocked for parties or single
 * characters follows party changes. When a character joins, leaves or a
 * scope changes, the content is re-encrypted for the right players. The
 * same goes for wiki entries and passages with an audience (phase P4).
 */
function UnlockReconciler({ campaignId, keys, identity }: { campaignId: string; keys: CampaignKeys; identity: Identity }) {
  const [run, setRun] = useState(0);
  const running = useRef(false);
  const again = useRef(false);
  useRealtime(campaignId, UNLOCK_TABLES, () => setRun((count) => count + 1), { throttleMs: 3000 });

  useEffect(() => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    reconcileUnlocks(campaignId, keys, identity)
      .catch((err) => console.error('[campaign-keys] Updating unlocked content failed:', err))
      // Wiki entries and secret passages for parties or characters follow the same changes
      .then(() => reconcileWikiAudiences(campaignId, keys, identity))
      .catch((err) => console.error('[campaign-keys] Updating wiki audiences failed:', err))
      // Quests for parties or characters too
      .then(() => reconcileQuestAudiences(campaignId, keys, identity))
      .catch((err) => console.error('[campaign-keys] Updating quest audiences failed:', err))
      // And shops
      .then(() => reconcileShopAudiences(campaignId, keys, identity))
      .catch((err) => console.error('[campaign-keys] Updating shop audiences failed:', err))
      // And secret passages of quests and journal entries
      .then(() => reconcileFragmentAudiences(campaignId, keys, identity))
      .catch((err) => console.error('[campaign-keys] Updating passage audiences failed:', err))
      .finally(() => {
        running.current = false;
        if (again.current) {
          again.current = false;
          setRun((count) => count + 1);
        }
      });
  }, [campaignId, keys, identity, run]);
  return null;
}

function Runner({ campaignId, campaignPublicId, identity, labels }: { campaignId: string; campaignPublicId: string; identity: Identity; labels: Labels }) {
  const [result, setResult] = useState<CampaignKeys | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const previous = useRef<CampaignKeys | null>(null);

  // New members, delivered copies and rotations elsewhere: check again.
  useRealtime(campaignId, KEY_TABLES, () => setRun((count) => count + 1));

  useEffect(() => {
    let active = true;
    ensureCampaignKeys(campaignId, identity)
      .then((keys) => {
        if (!active) return;
        setResult(keys);
        setFailed(false);
        if (keysChanged(previous.current, keys)) notifyCampaignKeysChanged(campaignId);
        previous.current = keys;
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
  }, [campaignId, identity, run]);

  if (failed) return <Alert tone="danger">{labels.failed}</Alert>;
  if (!result) return null;
  return (
    <>
      {result.waiting.length > 0 && <Alert tone="info">{labels.waiting}</Alert>}
      {result.keyChanges.length > 0 && (
        <Alert tone="warning">
          {formatMessage(labels.keyChanges, { count: result.keyChanges.length })}{' '}
          <a href={`${campaignPlayersPath(campaignPublicId)}?tab=fingerprints`} className="underline">
            {labels.compareFingerprints}
          </a>
        </Alert>
      )}
      {result.state.isDm && result.keys.dm && <UnlockReconciler campaignId={campaignId} keys={result} identity={identity} />}
    </>
  );
}

export default function CampaignKeyStatus({ lang, userId, campaignId, campaignPublicId }: CampaignKeyStatusProps) {
  const dictionary = getTranslations(lang);
  const labels = dictionary.campaignKeys.status;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [reason, setReason] = useState<Reason>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [stateRun, setStateRun] = useState(0);

  // While locked, keep the reason current (e.g. a key arrived to receive).
  useRealtime(campaignId, KEY_TABLES, () => setStateRun((count) => count + 1), { enabled: identity === null });
  // Another island unlocked the keys: run silently from now on.
  useEffect(() => (identity === null ? onIdentityUnlocked(() => setStateRun((count) => count + 1)) : undefined), [identity]);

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
  }, [userId, campaignId, stateRun]);

  if (identity) {
    return (
      <div className="mb-6 space-y-3 empty:hidden">
        <Runner campaignId={campaignId} campaignPublicId={campaignPublicId} identity={identity} labels={labels} />
      </div>
    );
  }
  if (!reason) return null;

  return (
    <div className="mb-6 space-y-3">
      {unlocking ? (
        <IdentityGate userId={userId} labels={dictionary.identity} compact>
          {(unlocked) => <Runner campaignId={campaignId} campaignPublicId={campaignPublicId} identity={unlocked} labels={labels} />}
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
