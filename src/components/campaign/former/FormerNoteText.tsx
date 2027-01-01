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
import type { FormerMark } from '../../../lib/crypto/formerMembers';
import { resyncCampaign } from '../../../lib/realtime/client';
import { formatCount, formatMessage } from '../../../lib/ui/format';
import { queueToast, showFailure, showToast } from '../../../lib/ui/toast';
import type { FormerRowMark } from './FormerNote';

/** The weakest one speaks for all rows shown together */
const ORDER: readonly FormerMark['state'][] = ['unconfirmed', 'vouched', 'confirmed'];

export default function FormerNoteText({ rows, withheld, isDm, ledger, className, onVouched, doubts = [] }: { rows: readonly (FormerRowMark & { former: FormerMark })[]; withheld: boolean; isDm: boolean; ledger?: ReactNode; className?: string; onVouched?: () => void; doubts?: readonly string[] }) {
  const dictionary = getTranslations(pageLocale());
  const t = dictionary.closing.former;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const weakest = [...rows].sort((a, b) => ORDER.indexOf(a.former.state) - ORDER.indexOf(b.former.state))[0];
  const { state, by } = weakest.former;

  if (state !== 'unconfirmed') {
    // Possible values are taken without the DM looking at them (`formerCheck.ts`), so the note doesn't claim it
    const checked = state === 'vouched' && rows.every((row) => row.former.state !== 'vouched' || row.npcValues);
    const text = checked ? (by ? formatMessage(t.npcCheckedBy, { name: by }) : t.npcChecked) : state === 'confirmed' ? (by ? formatMessage(t.confirmedBy, { name: by }) : t.confirmed) : by ? formatMessage(t.vouchedBy, { name: by }) : t.vouched;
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
      const { vouchFor } = await import('../../../lib/closing/confirm');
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

  const wrong = doubts.length > 0;
  const hint = rows.some(({ npcValues, former }) => npcValues && former.state === 'unconfirmed') ? (wrong ? t.npcValuesHint : t.npcHint) : t.unconfirmedHint;

  // Only texts of an NPC are left: they are there to be read, and nothing waits for a DM
  const quiet = !asking && rows.every(({ npcText, former }) => npcText || former.state !== 'unconfirmed');
  if (quiet) {
    return (
      <p className={`flex clear-both flex-wrap items-center gap-x-1.5 text-2xs text-fg-muted ${className ?? ''}`}>
        <Icon name="history" className="shrink-0" />
        {t.npcText}
        {isDm && (
          <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
            {t.vouch}
          </Button>
        )}
      </p>
    );
  }

  return (
    // Below a large initial of a short text, never beside it
    <div className={`clear-both space-y-2 ${className ?? ''}`}>
      <Alert tone="warning">
        <strong className="block">{ledger ? formatCount(t.ledgerOpen, rows.length, pageLocale()) : wrong ? t.npcValues : t.unconfirmed}</strong>
        {ledger}
        {wrong && (
          <ul className="my-1 list-disc space-y-0.5 pl-5">
            {doubts.map((doubt) => (
              <li key={doubt}>{doubt}</li>
            ))}
          </ul>
        )}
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
