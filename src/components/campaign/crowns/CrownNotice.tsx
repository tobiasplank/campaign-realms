/**
 * What DMs see above the member list while the owner is away or a DM asks
 * for the gold crown (plan 20261221_plan_next_stage/03_roles.md, section 4).
 */
import { useState } from 'react';
import Button from '../../base/Button';
import type { Locale } from '../../../i18n';
import '../../../i18n/parts/crowns';
import type { TranslationDictionary } from '../../../i18n/en';
import { CROWN_TERMS, crownNotice, endCrownRequest, formatDeadline, requestCrown, requestDay, type Crowns } from '../../../lib/campaign/crowns';
import { formatMessage } from '../../../lib/ui/format';
import { errorTone, shownMessage } from '../../../lib/ui/serverMessage';
import { showToast } from '../../../lib/ui/toast';
import { CrownAnswerDialog } from './CrownAnswer';
import { CrownMark, type CrownKind } from './CrownTag';

interface CrownNoticeProps {
  campaignId: string;
  campaignTitle: string;
  userId: string;
  crowns: Crowns;
  nameOf: (id: string) => string;
  lang: Locale;
  dictionary: TranslationDictionary;
  onChanged: () => void;
}

export default function CrownNotice({ campaignId, campaignTitle, userId, crowns, nameOf, lang, dictionary, onChanged }: CrownNoticeProps) {
  const c = dictionary.crowns;
  const t = c.notice;
  const [busy, setBusy] = useState(false);
  const [answering, setAnswering] = useState(false);
  const notice = crownNotice(crowns, userId);
  if (!notice) return null;

  const owner = nameOf(crowns.ownerId);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      showToast(done);
    } catch (err) {
      showToast(shownMessage(err, c.errors.failed), errorTone(err));
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  let kind: CrownKind = 'gold';
  let title: string;
  let text: string;
  let action = null;
  let progress = null;
  if (notice.kind === 'running') {
    const { request, mine, answer } = notice;
    const name = nameOf(request.requesterId);
    const date = formatDeadline(request.dueAt, lang);
    const { day, of } = requestDay(request, Date.now());
    title = answer ? formatMessage(c.answer.title, { name }) : mine ? t.runningTitleMine : formatMessage(t.runningTitle, { name });
    text = answer
      ? formatMessage(c.answer.text, { name, campaign: campaignTitle, days: request.absentDays, date })
      : formatMessage(mine ? t.runningMine : t.running, { owner, name, date });
    progress = (
      <div className="max-w-xs space-y-1">
        <div className="flex gap-1" aria-hidden="true">
          {Array.from({ length: of }, (_, index) => (
            <span key={index} className={`h-1 flex-1 rounded-full ${index < day ? 'bg-gold' : 'bg-line'}`} />
          ))}
        </div>
        <p className="text-2xs text-fg-muted">{formatMessage(t.day, { day, of })}</p>
      </div>
    );
    if (answer) {
      action = (
        <Button size="sm" variant="primary" icon="crown" onClick={() => setAnswering(true)}>
          {t.answer}
        </Button>
      );
    } else if (mine) {
      action = (
        <Button size="sm" variant="secondary" busy={busy} onClick={() => void run(() => endCrownRequest(campaignId), t.withdrawn)}>
          {t.withdraw}
        </Button>
      );
    }
  } else {
    kind = notice.by === 'deputy' ? 'silver' : 'gold';
    title = formatMessage(t.awayTitle, { name: owner, days: notice.days });
    const values = { name: owner, answer: CROWN_TERMS[notice.by].answer };
    text = !notice.ask ? formatMessage(t.silverWaits, { deputy: nameOf(crowns.deputyId ?? '') }) : formatMessage(notice.by === 'deputy' ? t.askSilver : t.askGold, values);
    if (notice.ask) {
      action = (
        <Button size="sm" variant="primary" icon="crown" busy={busy} onClick={() => void run(() => requestCrown(campaignId), formatMessage(t.asked, { name: owner }))}>
          {notice.by === 'deputy' ? t.takeOver : t.ask}
        </Button>
      );
    }
  }

  return (
    <section className="flex gap-3 rounded-xl border border-line-gold bg-surface p-4" aria-label={title}>
      <CrownMark kind={kind} className="mt-0.5 text-xl" />
      <div className="min-w-0 space-y-3">
        <div className="space-y-1">
          <h3 className="font-serif text-base font-bold text-heading">{title}</h3>
          <p className="max-w-2xl text-sm text-fg-secondary">{text}</p>
        </div>
        {progress}
        {action}
      </div>
      {answering && notice.kind === 'running' && (
        <CrownAnswerDialog
          request={{ campaignId, title: campaignTitle, requesterId: notice.request.requesterId, requesterName: nameOf(notice.request.requesterId), absentDays: notice.request.absentDays, dueAt: notice.request.dueAt }}
          lang={lang}
          onClose={() => setAnswering(false)}
          onKept={() => {
            setAnswering(false);
            onChanged();
          }}
        />
      )}
    </section>
  );
}
