/**
 * The words of `FormerNote`: who confirmed what a former member wrote, or
 * that nobody did in time. Then it is for reading only, until a DM who read
 * it vouches for it under their own name.
 */
import { useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/closing';
import { pageLocale } from '../../../i18n/load';
import { vouchFor } from '../../../lib/closing/confirm';
import type { FormerMark } from '../../../lib/crypto/formerMembers';
import { resyncCampaign } from '../../../lib/realtime/client';
import { formatCount, formatMessage } from '../../../lib/ui/format';
import { queueToast, showFailure, showToast } from '../../../lib/ui/toast';
import type { FormerRowMark } from './FormerNote';

/** The weakest one speaks for all rows shown together */
const ORDER: readonly FormerMark['state'][] = ['unconfirmed', 'vouched', 'confirmed'];

export default function FormerNoteText({ rows, withheld, isDm, ledger, className, onVouched }: { rows: readonly (FormerRowMark & { former: FormerMark })[]; withheld: boolean; isDm: boolean; ledger?: ReactNode; className?: string; onVouched?: () => void }) {
  const dictionary = getTranslations(pageLocale());
  const t = dictionary.closing.former;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const weakest = [...rows].sort((a, b) => ORDER.indexOf(a.former.state) - ORDER.indexOf(b.former.state))[0];
  const { state, by } = weakest.former;

  if (state !== 'unconfirmed') {
    const text = state === 'confirmed' ? (by ? formatMessage(t.confirmedBy, { name: by }) : t.confirmed) : by ? formatMessage(t.vouchedBy, { name: by }) : t.vouched;
    return (
      <p className={`flex clear-both items-center gap-1.5 text-2xs text-fg-muted ${className ?? ''}`}>
        <Icon name="history" className="shrink-0" />
        {text}
      </p>
    );
  }

  const vouch = async () => {
    setBusy(true);
    try {
      const { campaignId } = weakest;
      const left = await vouchFor(campaignId, rows.flatMap(({ id, former }) => (former.state === 'unconfirmed' ? [{ id, seen: former.seen }] : [])));
      // A view that loads anew shows it afterwards
      const say = onVouched ? queueToast : showToast;
      if (left > 0) say(formatCount(t.vouchLeft, left, pageLocale()), 'warning');
      else say(t.vouchDone);
      if (onVouched) onVouched();
      else resyncCampaign(campaignId);
    } catch (err) {
      showFailure(err, dictionary.closing.errors.failed);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  const hint = rows.some(({ npcValues, former }) => npcValues && former.state === 'unconfirmed') ? t.npcHint : t.unconfirmedHint;

  return (
    // Below a large initial of a short text, never beside it
    <div className={`clear-both space-y-2 ${className ?? ''}`}>
      <Alert tone="warning">
        <strong className="block">{ledger ? formatCount(t.ledgerOpen, rows.length, pageLocale()) : t.unconfirmed}</strong>
        {ledger}
        {asking ? t.vouchQuestion : !ledger && hint}
        {isDm && withheld && <span className="block">{t.withheld}</span>}
      </Alert>
      {isDm &&
        (asking ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" busy={busy} onClick={() => void vouch()}>
              {t.vouch}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(false)}>
              {dictionary.closing.dialog.cancel}
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>
            {t.vouch}
          </Button>
        ))}
    </div>
  );
}
