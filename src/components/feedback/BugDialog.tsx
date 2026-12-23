/**
 * The bug report (phase F). It shows exactly what will be sent: sanitized
 * error data, no ids, no names, no encrypted content.
 */
import { useCallback, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import TextField from '../base/TextField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import { buildBugReport, sendBugReport, type BugDetail } from '../../lib/feedback/capture';
import { REPORT_LIMITS } from '../../lib/feedback/sanitize';
import { showToast } from '../../lib/ui/toast';

export default function BugDialog({ detail, lang, onClose }: { detail: BugDetail; lang: Locale; onClose: () => void }) {
  const t = getTranslations(lang).reports;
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
