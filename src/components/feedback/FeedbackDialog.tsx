/** Feedback to the operators (phase F), anonymous unless the member leaves a contact. */
import { useCallback, useState } from 'react';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import DetailDrawer from '../base/DetailDrawer';
import SegmentedControl from '../base/SegmentedControl';
import TextField from '../base/TextField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import { apiFetch } from '../../lib/api/request';
import { BUG_REPORT_EVENT, type BugDetail } from '../../lib/feedback/capture';
import { FEEDBACK_KINDS, REPORT_LIMITS, type FeedbackKind } from '../../lib/feedback/sanitize';
import { showToast } from '../../lib/ui/toast';

export default function FeedbackDialog({ lang, onClose }: { lang: Locale; onClose: () => void }) {
  const t = getTranslations(lang).reports;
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

  // Something broken is told with what the page knows about it
  const reportBug = () => {
    onClose();
    window.dispatchEvent(new CustomEvent<BugDetail>(BUG_REPORT_EVENT, { detail: { code: 'manual', message: '' } }));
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
          <Button variant="ghost" icon="bug" onClick={reportBug} disabled={busy}>
            {t.reportBug}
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
