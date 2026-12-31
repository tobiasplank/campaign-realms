/**
 * The bug report (phase F). It shows exactly what will be sent: sanitized
 * error data, no ids, no names, no encrypted content; in plain lines, with
 * the technical traces below them as they are (redesign, stage 4).
 */
import { useCallback, useMemo, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import TextField from '../base/TextField';
import { DeskScene, ReportWays } from './reportParts';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import { buildBugReport, sendBugReport, type BugDetail } from '../../lib/feedback/capture';
import { REPORT_LIMITS } from '../../lib/feedback/sanitize';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import sceneStyles from '../../styles/releases.late.css?url';

/** The painting behind the title, by address: `later` loads it before the dialog shows */
export const styles = sceneStyles;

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

  // The message of an error is part of the traces; what a page says itself stands on its own line
  const traces = report ? [report.message, report.stack, ...report.errors.flatMap((error) => [error.message, error.stack])].filter(Boolean).join('\n') : '';

  return (
    <Dialog
      scene={<DeskScene />}
      open
      size="sm"
      title={t.bugTitle}
      description={t.bugIntro}
      onClose={close}
      closeLabel={t.close}
      footer={
        <ReportWays>
          <Button variant="primary" busy={busy} disabled={!report} onClick={() => void send()}>
            {t.bugSend}
          </Button>
          <Button variant="ghost" onClick={close} disabled={busy}>
            {t.cancel}
          </Button>
        </ReportWays>
      }
    >
      <div className="space-y-4">
        <TextField label={t.bugComment} value={comment} onChange={setComment} rows={3} maxLength={REPORT_LIMITS.comment} hint={t.bugCommentHint} />
        {report ? (
          <details className="group realm-surface px-4 py-3" open>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-fg">
              {t.bugPreview}
              <Icon name="chevron-down" className="transition-transform group-open:rotate-180" />
            </summary>
            <ul className="mt-2 space-y-1 text-sm text-fg-secondary">
              {report.comment && <li>{t.sent.comment}</li>}
              <li className="wrap-anywhere">{formatMessage(t.sent.page, { page: report.route })}</li>
              <li className="wrap-anywhere">{formatMessage(t.sent.version, { version: report.version, browser: report.userAgent })}</li>
              <li>{formatMessage(t.sent.language, { language: new Intl.DisplayNames(lang, { type: 'language' }).of(report.locale) ?? report.locale })}</li>
              <li>{formatMessage(t.sent.code, { code: report.code })}</li>
              {traces && (
                <li className="space-y-1">
                  <p>{t.sent.traces}</p>
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-2xs">{traces}</pre>
                </li>
              )}
            </ul>
          </details>
        ) : (
          <p className="text-sm text-fg-secondary">{t.bugEmpty}</p>
        )}
      </div>
    </Dialog>
  );
}
