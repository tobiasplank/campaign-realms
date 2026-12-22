/**
 * Feedback and bug report dialogs (phase F), mounted once per page for
 * signed-in users by BaseDocument. Opened through window events from the
 * profile menu, the "Report bug" button of error toasts, and unexpected
 * errors (which first show an error toast with that button).
 *
 * The bug report shows exactly what will be sent: sanitized error data,
 * no ids, no names, no encrypted content.
 */
import { apiFetch } from '../../lib/api/request';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import DetailDrawer from '../base/DetailDrawer';
import SegmentedControl from '../base/SegmentedControl';
import TextField from '../base/TextField';
import { getTranslations, type Locale } from '../../i18n';
import { BUG_REPORT_EVENT, FEEDBACK_EVENT, UNHANDLED_ERROR_EVENT, buildBugReport, installErrorCapture, sendBugReport, type BugDetail } from '../../lib/feedback/capture';
import { FEEDBACK_KINDS, REPORT_LIMITS, type FeedbackKind } from '../../lib/feedback/sanitize';
import { showToast } from '../../lib/ui/toast';

const UNHANDLED_TOAST_GAP_MS = 30_000;

export default function ReportDialogs({ lang }: { lang: Locale }) {
  const t = getTranslations(lang).reports;
  const [bug, setBug] = useState<BugDetail | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const lastUnhandled = useRef(0);

  useEffect(() => {
    installErrorCapture();
    const onBug = (event: Event) => setBug((event as CustomEvent<BugDetail>).detail);
    const onFeedback = () => setFeedbackOpen(true);
    const onUnhandled = () => {
      const now = Date.now();
      if (now - lastUnhandled.current < UNHANDLED_TOAST_GAP_MS) return;
      lastUnhandled.current = now;
      showToast(t.unexpected, 'danger', 10_000);
    };
    window.addEventListener(BUG_REPORT_EVENT, onBug);
    window.addEventListener(FEEDBACK_EVENT, onFeedback);
    window.addEventListener(UNHANDLED_ERROR_EVENT, onUnhandled);
    return () => {
      window.removeEventListener(BUG_REPORT_EVENT, onBug);
      window.removeEventListener(FEEDBACK_EVENT, onFeedback);
      window.removeEventListener(UNHANDLED_ERROR_EVENT, onUnhandled);
    };
  }, [t]);

  return (
    <>
      {bug && <BugDialog detail={bug} lang={lang} t={t} onClose={() => setBug(null)} />}
      {feedbackOpen && <FeedbackDialog t={t} onClose={() => setFeedbackOpen(false)} />}
    </>
  );
}

type Labels = ReturnType<typeof getTranslations>['reports'];

function BugDialog({ detail, lang, t, onClose }: { detail: BugDetail; lang: string; t: Labels; onClose: () => void }) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const report = useMemo(() => buildBugReport(detail, comment, lang), [detail, comment, lang]);
  const close = useCallback(() => onClose(), [onClose]);

  const send = async () => {
    if (!report) return;
    setBusy(true);
    const ok = await sendBugReport(report);
    setBusy(false);
    if (ok) {
      showToast(t.bugSent);
      onClose();
    } else showToast(t.sendFailed, 'warning');
  };

  return (
    <DetailDrawer
      open
      title={t.bugTitle}
      onClose={close}
      closeLabel={t.close}
      footer={
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon="check" busy={busy} disabled={!report} onClick={() => void send()}>
            {t.bugSend}
          </Button>
          <Button variant="ghost" onClick={close} disabled={busy}>
            {t.cancel}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Alert tone="warning">{t.bugWarning}</Alert>
        <TextField label={t.bugComment} value={comment} onChange={setComment} rows={3} maxLength={REPORT_LIMITS.comment} hint={t.bugCommentHint} />
        <div className="space-y-1">
          <p className="text-xs font-medium text-fg-secondary">{t.bugPreview}</p>
          {report ? (
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-md border border-line-subtle bg-surface-sunken p-3 font-mono text-2xs text-fg-secondary">{JSON.stringify(report, null, 2)}</pre>
          ) : (
            <p className="text-2xs text-fg-muted">{t.bugEmpty}</p>
          )}
        </div>
      </div>
    </DetailDrawer>
  );
}

function FeedbackDialog({ t, onClose }: { t: Labels; onClose: () => void }) {
  const [kind, setKind] = useState<FeedbackKind>('idea');
  const [message, setMessage] = useState('');
  const [anonymous, setAnonymous] = useState(true);
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => onClose(), [onClose]);

  const send = async () => {
    if (!message.trim()) return;
    setBusy(true);
    const response = await apiFetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, message, anonymous, contact }),
    }).catch(() => null);
    setBusy(false);
    if (response?.ok) {
      showToast(t.feedbackSent);
      onClose();
    } else showToast(response?.status === 429 ? t.tooMany : t.sendFailed, 'warning');
  };

  return (
    <DetailDrawer
      open
      title={t.feedbackTitle}
      onClose={close}
      closeLabel={t.close}
      footer={
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon="check" busy={busy} disabled={!message.trim()} onClick={() => void send()}>
            {t.feedbackSend}
          </Button>
          <Button variant="ghost" onClick={close} disabled={busy}>
            {t.cancel}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-fg-secondary">{t.feedbackIntro}</p>
        <SegmentedControl label={t.kind} value={kind} onChange={setKind} options={FEEDBACK_KINDS.map((value) => ({ value, label: t.kinds[value] }))} />
        <TextField label={t.message} value={message} onChange={setMessage} rows={6} maxLength={REPORT_LIMITS.feedback} showCounter required />
        <Checkbox label={t.anonymous} description={anonymous ? t.anonymousHint : t.withContactHint} checked={anonymous} onChange={setAnonymous} />
        {!anonymous && <TextField label={t.contact} value={contact} onChange={setContact} maxLength={REPORT_LIMITS.contact} hint={t.contactHint} />}
      </div>
    </DetailDrawer>
  );
}
