/**
 * Admin console: feedback and bug reports (phase F). Admins set a status and
 * a note; completing a report deletes it for good.
 */
import { apiFetch } from '../../lib/api/request';
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import type { AdminBugReport, AdminFeedback, ReportStatus } from '../../lib/feedback/admin';
import { showToast } from '../../lib/ui/toast';
import { fetchWire } from '../../lib/api/client';
import { arr, looseObject, nullable, obj, oneOf, str, type Parser } from '../../lib/api/wire';
import { compareVersions, parseVersion } from '../../lib/versions/version';
import { FEEDBACK_KINDS } from '../../lib/feedback/sanitize';

type Labels = ReturnType<typeof getTranslations>['reports']['admin'];
type View = 'feedback' | 'bug';

const statusWire = oneOf(['new', 'in_progress'] as const);

const reportsWire: Parser<{ feedback: AdminFeedback[]; bugs: AdminBugReport[] }> = looseObject({
  feedback: arr(
    obj({ id: str, kind: oneOf(FEEDBACK_KINDS), message: str, contact: nullable(str), username: nullable(str), status: statusWire, note: str, createdAt: str }),
  ),
  bugs: arr(
    obj({
      id: str,
      code: str,
      message: str,
      stack: str,
      route: str,
      version: str,
      userAgent: str,
      locale: str,
      comment: str,
      errors: arr(obj({ message: str, stack: str })),
      status: statusWire,
      note: str,
      createdAt: str,
    }),
  ),
});

/** Newest first; reports from before versions existed come last */
function newestVersionFirst(a: string, b: string): number {
  const [first, second] = [a, b].map((text) => parseVersion(text.split('+', 1)[0]));
  if (first && second) return compareVersions(second, first) || a.localeCompare(b, 'en');
  return first ? -1 : second ? 1 : a.localeCompare(b, 'en');
}

export default function AdminReports({ lang }: { lang: Locale }) {
  const dictionary = getTranslations(lang).reports;
  const t = dictionary.admin;
  const [view, setView] = useState<View>('feedback');
  const [data, setData] = useState<{ feedback: AdminFeedback[]; bugs: AdminBugReport[] } | null>(null);
  const [version, setVersion] = useState('');
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const body = await fetchWire('/api/admin/reports', undefined, reportsWire, (status) => new Error(`reports request failed (${status})`)).catch((err: unknown) => {
      console.error('[reports] Loading reports failed:', err);
      return null;
    });
    if (!body) {
      setFailed(true);
      return;
    }
    setData(body);
    setFailed(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const patch = async (type: View, id: string, change: { status?: ReportStatus; note?: string }) => {
    const response = await apiFetch('/api/admin/reports', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, id, ...change }) }).catch(() => null);
    if (!response?.ok) showToast(t.saveFailed, 'danger');
    else {
      showToast(t.saved);
      await load();
    }
  };

  const complete = async (type: View, id: string) => {
    const response = await apiFetch(`/api/admin/reports?type=${type}&id=${id}`, { method: 'DELETE' }).catch(() => null);
    if (!response?.ok) showToast(t.saveFailed, 'danger');
    else {
      showToast(t.completed);
      await load();
    }
  };

  if (failed && !data) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!data) return <p className="text-sm text-fg-muted">{t.loading}</p>;

  const versions = [...new Set(data.bugs.map((item) => item.version))].sort(newestVersionFirst);
  // The filtered version disappears with its last report
  const shownVersion = versions.includes(version) ? version : '';
  const bugs = data.bugs.filter((item) => !shownVersion || item.version === shownVersion);
  const time = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <div className="space-y-4">
      <SegmentedControl
        label={t.view}
        value={view}
        onChange={setView}
        options={[
          { value: 'feedback', label: `${t.feedback} (${data.feedback.length})` },
          { value: 'bug', label: `${t.bugs} (${data.bugs.length})` },
        ]}
      />
      <p className="text-2xs text-fg-muted">{t.completeHint}</p>
      {view === 'bug' && versions.length > 1 && (
        <SelectField
          label={t.version}
          value={shownVersion}
          onChange={setVersion}
          options={[{ value: '', label: t.allVersions }, ...versions.map((entry) => ({ value: entry, label: entry }))]}
          className="max-w-xs"
        />
      )}
      {view === 'feedback' ? (
        data.feedback.length === 0 ? (
          <p className="text-sm text-fg-muted">{t.noFeedback}</p>
        ) : (
          <ul className="space-y-3">
            {data.feedback.map((item) => (
              <ReportCard key={item.id} t={t} status={item.status} note={item.note} onPatch={(change) => void patch('feedback', item.id, change)} onComplete={() => void complete('feedback', item.id)}>
                <div className="flex flex-wrap items-center gap-2 text-2xs text-fg-muted">
                  <span className="font-semibold text-fg-secondary">{dictionary.kinds[item.kind]}</span>
                  <span>{time.format(new Date(item.createdAt))}</span>
                  <span>{item.username || item.contact ? [item.username, item.contact].filter(Boolean).join(' · ') : t.anonymous}</span>
                </div>
                <p className="whitespace-pre-line text-sm text-fg">{item.message}</p>
              </ReportCard>
            ))}
          </ul>
        )
      ) : data.bugs.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.noBugs}</p>
      ) : (
        <ul className="space-y-3">
          {bugs.map((item) => (
            <ReportCard key={item.id} t={t} status={item.status} note={item.note} onPatch={(change) => void patch('bug', item.id, change)} onComplete={() => void complete('bug', item.id)}>
              <div className="flex flex-wrap items-center gap-2 text-2xs text-fg-muted">
                <span className="font-mono text-fg-secondary">{item.route || '/'}</span>
                <span>{time.format(new Date(item.createdAt))}</span>
                <span>{item.userAgent}</span>
                <span>{item.locale}</span>
                <span>v{item.version}</span>
                <span>{item.code}</span>
              </div>
              {item.message && <p className="font-mono text-xs text-danger">{item.message}</p>}
              {item.comment && <p className="whitespace-pre-line text-sm text-fg">{item.comment}</p>}
              {(item.stack || item.errors.length > 0) && (
                <details className="text-2xs">
                  <summary className="cursor-pointer text-fg-secondary">{t.technical}</summary>
                  <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-md border border-line-subtle bg-surface-sunken p-3 font-mono text-fg-secondary">
                    {[item.stack, ...item.errors.map((error) => `${error.message}\n${error.stack}`)].filter(Boolean).join('\n\n')}
                  </pre>
                </details>
              )}
            </ReportCard>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReportCard(props: { t: Labels; status: ReportStatus; note: string; onPatch: (change: { status?: ReportStatus; note?: string }) => void; onComplete: () => void; children: React.ReactNode }) {
  const { t } = props;
  const [note, setNote] = useState(props.note);
  return (
    <li className="space-y-2 rounded-lg border border-line-subtle bg-surface p-4">
      {props.status === 'in_progress' && <Tag variant="warning">{t.inProgress}</Tag>}
      {props.children}
      <TextField label={t.note} value={note} onChange={setNote} rows={2} maxLength={2000} />
      <div className="flex flex-wrap gap-2">
        {note !== props.note && (
          <Button size="sm" variant="secondary" icon="save" onClick={() => props.onPatch({ note })}>
            {t.saveNote}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => props.onPatch({ status: props.status === 'new' ? 'in_progress' : 'new' })}>
          {props.status === 'new' ? t.markInProgress : t.markNew}
        </Button>
        <ConfirmButton size="sm" variant="primary" icon="check" confirmLabel={t.completeConfirm} onConfirm={props.onComplete}>
          {t.complete}
        </ConfirmButton>
      </div>
    </li>
  );
}
