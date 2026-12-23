/**
 * Feedback and bug report dialogs (phase F), mounted once per page for
 * signed-in users by BaseDocument. Opened through window events from the
 * profile menu, the "Report bug" button of error toasts, and unexpected
 * errors (which first show an error toast with that button). The dialogs
 * themselves load when they open (fix plan S8).
 */
import { useEffect, useRef, useState } from 'react';
import { later } from '../base/Later';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import { BUG_REPORT_EVENT, FEEDBACK_EVENT, UNHANDLED_ERROR_EVENT, installErrorCapture, type BugDetail } from '../../lib/feedback/capture';
import { showToast } from '../../lib/ui/toast';

const BugDialog = later(() => import('./BugDialog'));
const FeedbackDialog = later(() => import('./FeedbackDialog'));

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
      {bug && <BugDialog detail={bug} lang={lang} onClose={() => setBug(null)} />}
      {feedbackOpen && <FeedbackDialog lang={lang} onClose={() => setFeedbackOpen(false)} />}
    </>
  );
}
