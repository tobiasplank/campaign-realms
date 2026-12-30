/**
 * Admin area: feedback and bug reports (phase F, redesign stage 11). Admins
 * set a status and a note; completing a report deletes it for good. Wide
 * screens show the list beside the chosen report, phones a card for each.
 */
import { apiFetch } from '../../lib/api/request';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmDialog from '../base/ConfirmDialog';
import Icon from '../base/Icon';
import { LoadingNote, PlaceholderRows } from '../base/Placeholder';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import { getTranslations, translate, type Locale } from '../../i18n';
import '../../i18n/parts/admin';
import '../../i18n/parts/base';
import '../../i18n/parts/versions';
import type { AdminBugReport, AdminFeedback, ReportStatus } from '../../lib/feedback/admin';
import { showToast } from '../../lib/ui/toast';
import { fetchWire } from '../../lib/api/client';
import { arr, looseObject, nullable, obj, oneOf, str, type Parser } from '../../lib/api/wire';
import { versionLabel } from '../../lib/versions/display';
import { compareVersions, parseVersion } from '../../lib/versions/version';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { FEEDBACK_KINDS } from '../../lib/feedback/sanitize';
import '../../styles/admin.css';
import { useUnsaved } from './useUnsaved';
import { useWide } from './useWide';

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

/** The version of a report without its build ("0.15.0-alpha+3f9c2ab") */
const versionOf = (item: AdminBugReport) => item.version.split('+', 1)[0];

/** Newest first; reports from before versions existed come last */
function newestVersionFirst(a: string, b: string): number {
  const [first, second] = [parseVersion(a), parseVersion(b)];
  if (first && second) return compareVersions(second, first) || a.localeCompare(b, 'en');
  return first ? -1 : second ? 1 : a.localeCompare(b, 'en');
}

type Report = { view: 'feedback'; item: AdminFeedback } | { view: 'bug'; item: AdminBugReport };
type Change = { status?: ReportStatus; note?: string };

export default function AdminReports({ lang }: { lang: Locale }) {
  const { reports: dictionary, admin } = getTranslations(lang);
  const t = dictionary.admin;
  const isWide = useWide();
  const [view, setView] = useState<View>('feedback');
  const [data, setData] = useState<{ feedback: AdminFeedback[]; bugs: AdminBugReport[] } | null>(null);
  const [version, setVersion] = useState('');
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  /** Notes typed and not saved yet, by report; they outlive a change of the shown report */
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [asked, setAsked] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const isSlow = useDelayedFlag(data === null && !failed);
  useUnsaved(Object.keys(notes).length > 0);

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

  const typeNote = (item: Report['item'], note: string | null) =>
    setNotes(({ [item.id]: _, ...others }) => (note === null || note === item.note ? others : { ...others, [item.id]: note }));

  const patch = async ({ view: type, item }: Report, change: Change): Promise<boolean> => {
    setBusy(true);
    const response = await apiFetch('/api/admin/reports', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, id: item.id, ...change }) }).catch(() => null);
    if (response?.ok) {
      showToast(t.saved);
      await load();
      if (change.note !== undefined) typeNote(item, null);
    } else showToast(t.saveFailed, 'danger');
    setBusy(false);
    return response?.ok === true;
  };

  const complete = async ({ view: type, item }: Report) => {
    setBusy(true);
    const response = await apiFetch(`/api/admin/reports?type=${type}&id=${item.id}`, { method: 'DELETE' }).catch(() => null);
    if (response?.ok) {
      showToast(t.completed);
      typeNote(item, null);
      setAsked(null);
      await load();
    } else showToast(t.saveFailed, 'danger');
    setBusy(false);
  };

  if (failed && !data)
    return (
      <Alert
        tone="danger"
        action={
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            {admin.retry}
          </Button>
        }
      >
        {t.loadFailed}
      </Alert>
    );
  if (!data) return isSlow ? <LoadingNote>{t.loading}</LoadingNote> : <PlaceholderRows count={4} />;

  const versions = [...new Set(data.bugs.map(versionOf))].sort(newestVersionFirst);
  // The filtered version disappears with its last report
  const shownVersion = versions.includes(version) ? version : '';
  const reports: Report[] =
    view === 'feedback' ? data.feedback.map((item) => ({ view: 'feedback', item })) : data.bugs.filter((item) => !shownVersion || versionOf(item) === shownVersion).map((item) => ({ view: 'bug', item }));
  const open = reports.find(({ item }) => item.id === chosen) ?? reports.at(0);

  const time = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  const languages = new Intl.DisplayNames(lang, { type: 'language' });
  const atTime = (item: Report['item']) => time.format(new Date(item.createdAt));
  const nameOfVersion = (value: string) => (parseVersion(value) ? versionLabel(value, (path, params) => translate(lang, path, params)) : value);
  const sender = (item: AdminFeedback) => {
    const name = item.username ? formatMessage(t.account, { name: item.username }) : t.anonymous;
    return item.contact ? formatMessage(t.withContact, { name, contact: item.contact }) : name;
  };
  const browser = (item: AdminBugReport) => {
    let language = item.locale;
    try {
      language = languages.of(item.locale) ?? item.locale;
    } catch {
      // Not a language code: shown as it was sent
    }
    return [item.userAgent, language].filter(Boolean).join(', ');
  };
  const technical = (item: AdminBugReport) => [item.stack, ...item.errors.map((error) => `${error.message}\n${error.stack}`)].filter(Boolean).join('\n\n');

  const actions = (report: Report) => (
    <ReportActions
      key={report.item.id}
      t={t}
      report={report}
      note={notes[report.item.id] ?? report.item.note}
      busy={busy}
      isWide={isWide}
      cancelLabel={admin.cancel}
      onNote={(note) => typeNote(report.item, note)}
      onPatch={(change) => patch(report, change)}
      onComplete={() => setAsked(report)}
    />
  );
  const details = (item: AdminBugReport) =>
    technical(item) && (
      <details className="text-xs">
        <summary className="cursor-pointer py-2 font-bold">{t.technical}</summary>
        <pre className="max-h-72 overflow-auto font-mono text-2xs break-all whitespace-pre-wrap text-fg-secondary">{technical(item)}</pre>
      </details>
    );

  const card = (report: Report) => (
    <li key={report.item.id} className="realm-surface space-y-1.5 px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <strong className="min-w-0 break-words">{report.view === 'bug' ? report.item.route || '/' : dictionary.kinds[report.item.kind]}</strong>
        {report.item.status === 'in_progress' && <Tag variant="gold">{t.inProgress}</Tag>}
      </div>
      <p className="text-xs break-words text-fg-secondary">{`${atTime(report.item)}, ${report.view === 'bug' ? browser(report.item) : sender(report.item)}`}</p>
      {report.view === 'feedback' ? (
        <p className="break-words whitespace-pre-line">{report.item.message}</p>
      ) : (
        <>
          {report.item.message && <p className="font-bold break-words text-danger">{report.item.message}</p>}
          {report.item.comment && <p className="break-words whitespace-pre-line">{report.item.comment}</p>}
          <p className="text-xs font-bold break-words">{formatMessage(t.versionAndCode, { version: nameOfVersion(versionOf(report.item)), code: report.item.code })}</p>
          {details(report.item)}
        </>
      )}
      {actions(report)}
    </li>
  );

  const detail = (report: Report) => {
    const { item } = report;
    const rows =
      report.view === 'bug'
        ? [
            [t.page, report.item.route || '/'],
            [t.browser, browser(report.item)],
            [t.version, report.item.version.includes('+') ? `${nameOfVersion(versionOf(report.item))} (${report.item.version.split('+')[1]})` : nameOfVersion(report.item.version)],
            [t.code, report.item.code],
          ]
        : [];
    return (
      <article className="min-w-0 space-y-3 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="realm-on-picture min-w-0 font-serif text-2xl leading-tight break-words text-heading">{report.view === 'bug' ? report.item.message || t.noMessage : dictionary.kinds[report.item.kind]}</h2>
          {item.status === 'in_progress' && <Tag variant="gold">{t.inProgress}</Tag>}
        </div>
        {rows.length > 0 && (
          <dl className="realm-surface realm-list-rule px-4 text-xs">
            {rows.map(([label, value]) => (
              <div key={label} className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-3 py-3">
                <dt className="text-fg-secondary">{label}</dt>
                <dd className="break-words">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {report.view === 'feedback' ? (
          <>
            <p className="text-xs break-words text-fg-secondary">{`${atTime(item)}, ${sender(report.item)}`}</p>
            <p className="break-words whitespace-pre-line">{report.item.message}</p>
          </>
        ) : (
          <>
            {report.item.comment && <p className="break-words whitespace-pre-line">{report.item.comment}</p>}
            {details(report.item)}
          </>
        )}
        {actions(report)}
      </article>
    );
  };

  const empty = view === 'feedback' ? t.noFeedback : t.noBugs;
  return (
    <div className="space-y-3">
      <Tabs
        idPrefix="reports"
        label={t.view}
        value={view}
        onChange={(next) => {
          setView(next);
          setChosen(null);
        }}
        tabs={[
          { id: 'feedback', label: `${t.feedback} (${data.feedback.length})` },
          { id: 'bug', label: `${t.bugs} (${data.bugs.length})` },
        ]}
      />
      <div {...tabPanelProps('reports', view, true)} className="space-y-3 outline-none">
        {view === 'bug' && versions.length > 1 && (
          <SelectField
            className="realm-admin__search realm-admin__search--labelled"
            label={t.version}
            value={shownVersion}
            onChange={setVersion}
            options={[{ value: '', label: t.allVersions }, ...versions.map((entry) => ({ value: entry, label: nameOfVersion(entry) }))]}
          />
        )}
        {reports.length === 0 && <p className="text-sm text-fg-secondary">{empty}</p>}
        {reports.length > 0 && !isWide && (
          <>
            <p className="text-xs">{t.completeHint}</p>
            <ul className="space-y-4">{reports.map(card)}</ul>
          </>
        )}
        {open && isWide && (
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-8">
            <div className="space-y-3">
              <ul className="realm-surface realm-list-rule px-4" aria-label={t.list}>
                {reports.map((report) => {
                  const isOpen = report.item.id === open.item.id;
                  return (
                    <li key={report.item.id}>
                      <button type="button" className="flex w-full cursor-pointer items-center justify-between gap-3 py-2.5 text-left text-xs" aria-current={isOpen || undefined} onClick={() => setChosen(report.item.id)}>
                        <span className="min-w-0">
                          <strong className={isOpen ? 'realm-chosen inline-block pb-1.5 break-words' : 'break-words'}>{report.view === 'bug' ? report.item.route || '/' : dictionary.kinds[report.item.kind]}</strong>
                          <span className="line-clamp-2 break-words">{report.item.message || t.noMessage}</span>
                          <span className="block text-2xs text-fg-secondary">{report.view === 'bug' ? `${atTime(report.item)}, ${nameOfVersion(versionOf(report.item))}` : atTime(report.item)}</span>
                        </span>
                        <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs">{t.completeHint}</p>
            </div>
            {detail(open)}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={asked !== null}
        title={t.completeTitle}
        label={t.completeBtn}
        keepLabel={admin.cancel}
        closeLabel={admin.close}
        busy={busy}
        onConfirm={() => asked && void complete(asked)}
        onClose={() => setAsked(null)}
      >
        {t.completeText}
      </ConfirmDialog>
    </div>
  );
}

interface ReportActionsProps {
  t: Labels;
  report: Report;
  /** As typed */
  note: string;
  busy: boolean;
  isWide: boolean;
  cancelLabel: string;
  onNote: (note: string | null) => void;
  onPatch: (change: Change) => Promise<boolean>;
  onComplete: () => void;
}

/** The note and what can be done; on phones the field opens only when asked for */
function ReportActions({ t, report: { item }, note, busy, isWide, cancelLabel, onNote, onPatch, onComplete }: ReportActionsProps) {
  const [writing, setWriting] = useState(note !== item.note);
  const isNew = item.status === 'new';
  const showsField = isWide || writing;
  const buttons: ReactNode[] = [];
  if (showsField) {
    buttons.push(
      <Button
        key="save"
        size="sm"
        variant="ghost"
        disabled={busy || note === item.note}
        onClick={() => {
          void onPatch({ note }).then((saved) => saved && setWriting(false));
        }}
      >
        {t.saveNote}
      </Button>,
    );
    if (!isWide)
      buttons.push(
        <Button
          key="cancel"
          size="sm"
          variant="ghost"
          onClick={() => {
            onNote(null);
            setWriting(false);
          }}
        >
          {cancelLabel}
        </Button>,
      );
  } else
    buttons.push(
      <Button key="write" size="sm" variant="ghost" onClick={() => setWriting(true)}>
        {item.note ? t.changeNote : t.addNote}
      </Button>,
    );
  return (
    <div className="space-y-1.5">
      {showsField && <TextField label={t.note} value={note} onChange={onNote} rows={2} maxLength={2000} />}
      {!showsField && item.note && (
        <div>
          <p className="realm-field-label">{t.note}</p>
          <p className="break-words whitespace-pre-line">{item.note}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-5">
        {buttons}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void onPatch({ status: isNew ? 'in_progress' : 'new' })}>
          {isNew ? t.markInProgress : t.markNew}
        </Button>
        <Button size="sm" variant="ghost" icon="check" className="lg:ml-auto" disabled={busy} onClick={onComplete}>
          {t.complete}
        </Button>
      </div>
    </div>
  );
}
