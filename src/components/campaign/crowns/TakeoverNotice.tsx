/**
 * Above every page of a campaign whose owner deleted their account (plan
 * documentation/20261225_plan_account_deletion.md, section 8): until when it
 * stays, and the button to take it over for whoever may.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/closing';
import { formatDeadline } from '../../../lib/campaign/crowns';
import { takeOverCampaign, type Takeover } from '../../../lib/closing/client';
import { formatMessage } from '../../../lib/ui/format';
import { shownMessage } from '../../../lib/ui/serverMessage';
import { queueToast } from '../../../lib/ui/toast';
import { reloadPage } from '../../../lib/ui/unsavedText';
import { CrownMark } from './CrownTag';

interface Props extends Takeover {
  lang: Locale;
  campaignId: string;
  userId: string;
  /** Whether the turn of others is over; the server's clock decides */
  mayNow: boolean;
}

/** A new key where the old one went with the account. The take-over holds without it as well: `KeyNotice` then offers it. */
async function newKey(userId: string, campaignId: string): Promise<boolean> {
  try {
    const [{ loadIdentityState }, { replaceLostDmKey }] = await Promise.all([import('../../../lib/crypto/identity'), import('../../../lib/campaign/lostKeys')]);
    const vault = await loadIdentityState(userId);
    return vault.state === 'unlocked' && (await replaceLostDmKey(campaignId, vault.identity));
  } catch (err) {
    console.error('[closing] Making a new DM key after the take-over failed:', err);
    return false;
  }
}

export default function TakeoverNotice({ lang, campaignId, userId, endsAt, mayFrom, mayNow }: Props) {
  const dictionary = getTranslations(lang);
  const t = dictionary.closing.takeover;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const takeOver = async () => {
    setBusy(true);
    setError(null);
    try {
      await takeOverCampaign(campaignId);
      queueToast((await newKey(userId, campaignId)) ? t.doneNewKey : t.done);
      // Another role, another menu and other keys: every part of the page starts anew
      reloadPage();
    } catch (err) {
      console.error('[closing] Taking the campaign over failed:', err);
      setError(shownMessage(err, dictionary.closing.errors.takeoverFailed));
      setBusy(false);
    }
  };

  return (
    <div className="px-4 pt-4 sm:px-6" data-workspace-notice>
      <section className="flex gap-3 rounded-xl border border-line-gold bg-surface p-4" aria-label={t.title}>
        <CrownMark kind="gold" className="mt-0.5 text-xl" />
        <div className="min-w-0 space-y-3">
          <div className="space-y-1">
            <h2 className="font-serif text-base font-bold text-heading">{t.title}</h2>
            <p className="max-w-2xl text-sm text-fg-secondary">{formatMessage(t.text, { date: formatDeadline(endsAt, lang) })}</p>
            <p className="max-w-2xl text-sm text-fg-secondary">{asking ? t.question : mayFrom === null ? t.never : mayNow ? t.now : formatMessage(t.later, { date: formatDeadline(mayFrom, lang) })}</p>
          </div>
          {error && <Alert tone="danger">{error}</Alert>}
          {mayNow &&
            (asking ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" icon="crown" busy={busy} onClick={() => void takeOver()}>
                  {t.confirm}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(false)}>
                  {dictionary.closing.dialog.cancel}
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="primary" icon="crown" onClick={() => setAsking(true)}>
                {t.button}
              </Button>
            ))}
        </div>
      </section>
    </div>
  );
}
