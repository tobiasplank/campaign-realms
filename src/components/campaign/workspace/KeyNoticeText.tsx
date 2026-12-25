/** The words of `KeyNotice`; while they stand there, a key that is handed on is picked up at once */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/keyNotice';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { restartCampaignKeys } from '../../../lib/campaign/lostKeys';
import type { MissingKeys } from '../../../lib/campaign/missingKeys';
import { loadIdentityState } from '../../../lib/crypto/identity';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const KEY_TABLES = ['campaign_keys'] as const;

interface KeyNoticeTextProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  missing: NonNullable<MissingKeys>;
}

/** The way on when nobody holds the key any more: says first what stays closed */
function RestartKeys({ lang, userId, campaignId }: Pick<KeyNoticeTextProps, 'lang' | 'userId' | 'campaignId'>) {
  const t = getTranslations(lang).keyNotice.restart;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restart = async () => {
    setBusy(true);
    setError(null);
    try {
      const state = await loadIdentityState(userId);
      // With the keys there, the notice above ends and the views load again
      if (state.state === 'unlocked') await restartCampaignKeys(campaignId, state.identity);
      setOpen(false);
    } catch (err) {
      console.error('[campaign-keys] The new start failed:', err);
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="mt-2 block">
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {t.open}
      </Button>
      <Dialog
        open={open}
        title={t.title}
        icon="key"
        onClose={() => setOpen(false)}
        closeLabel={t.cancel}
        footer={
          <>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              {t.cancel}
            </Button>
            <Button size="sm" variant="danger" busy={busy} onClick={() => void restart()}>
              {t.confirm}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-fg-secondary">
          {error && <Alert tone="danger">{error}</Alert>}
          <p>{t.text}</p>
          <p className="font-semibold text-fg">{t.closed}</p>
          <p>{t.final}</p>
        </div>
      </Dialog>
    </span>
  );
}

export default function KeyNoticeText({ lang, userId, campaignId, isDm, missing }: KeyNoticeTextProps) {
  const lookAgain = useCallback(async () => {
    try {
      const state = await loadIdentityState(userId);
      // Reports what it finds to `missingKeys`, which ends this notice
      if (state.state === 'unlocked') await ensureCampaignKeys(campaignId, state.identity);
    } catch (err) {
      console.error('[campaign-keys] Looking for the missing key failed:', err);
    }
  }, [userId, campaignId]);
  useRealtime(campaignId, KEY_TABLES, () => void lookAgain());
  // It may have come before this listened
  useEffect(() => void lookAgain(), [lookAgain]);

  return (
    <div className="px-4 pt-4 sm:px-6">
      <Alert tone={missing === 'waiting' ? 'info' : 'warning'}>
        {getTranslations(lang).keyNotice[missing]}
        {missing === 'lost' && isDm && <RestartKeys lang={lang} userId={userId} campaignId={campaignId} />}
      </Alert>
    </div>
  );
}
