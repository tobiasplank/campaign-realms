/** The words of `KeyNotice`, and for DM roles the way on when nobody can open the key any more */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/keyNotice';
import { restartCampaignKeys } from '../../../lib/campaign/lostKeys';
import type { MissingKeys } from '../../../lib/campaign/missingKeys';
import { loadIdentityState } from '../../../lib/crypto/identity';

interface KeyNoticeTextProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  missing: NonNullable<MissingKeys>;
}

/** The way on when nobody can open the key any more: says first what stays closed */
function RestartKeys({ lang, userId, campaignId, state: missing }: Pick<KeyNoticeTextProps, 'lang' | 'userId' | 'campaignId'> & { state: 'lost' | 'gone' | 'broken' }) {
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
          {missing !== 'gone' && <p>{missing === 'broken' ? t.finalBroken : t.final}</p>}
        </div>
      </Dialog>
    </span>
  );
}

export default function KeyNoticeText({ lang, userId, campaignId, isDm, missing }: KeyNoticeTextProps) {
  return (
    <div data-workspace-notice className="shrink-0 px-4 pt-4 sm:px-6">
      <Alert tone={missing === 'waiting' ? 'info' : 'warning'}>
        {getTranslations(lang).keyNotice[missing]}
        {(missing === 'lost' || missing === 'gone' || missing === 'broken') && isDm && <RestartKeys lang={lang} userId={userId} campaignId={campaignId} state={missing} />}
      </Alert>
    </div>
  );
}
