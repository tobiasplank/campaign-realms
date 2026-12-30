/**
 * Admin area: the log of what admins changed (redesign, stage 11), in words
 * the server has already put together (src/lib/admin/auditServer.ts). Older
 * entries come page by page.
 */
import { useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import SegmentedControl from '../base/SegmentedControl';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/admin';
import type { AuditEntry, AuditPage } from '../../lib/admin/auditServer';
import { AUDIT_FILTERS, type AuditFilter } from '../../lib/admin/auditText';
import { fetchWire } from '../../lib/api/client';
import { arr, looseObject, nullable, obj, str, type Parser } from '../../lib/api/wire';
import { ServerMessageError } from '../../lib/ui/serverMessage';
import '../../styles/admin.css';

const pageWire: Parser<AuditPage> = looseObject({ entries: arr<AuditEntry>(obj({ id: str, at: str, admin: str, action: str, target: nullable(str), details: nullable(str) })), next: nullable(str) });

/** `first`: the newest entries, null when the server could not read them */
export default function AdminAudit({ first, lang }: { first: AuditPage | null; lang: Locale }) {
  const labels = getTranslations(lang).admin;
  const text = labels.auditSection;
  const [filter, setFilter] = useState<AuditFilter>('all');
  const [page, setPage] = useState(first);
  const [failed, setFailed] = useState<{ filter: AuditFilter; before: string | null } | null>(first ? null : { filter: 'all', before: null });
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);

  const load = async (wanted: AuditFilter, before: string | null) => {
    const turn = ++asked.current;
    setBusy(true);
    setFailed(null);
    try {
      const params = new URLSearchParams({ filter: wanted, ...(before ? { before } : {}) });
      const next = await fetchWire(`/api/admin/audit-logs?${params}`, undefined, pageWire, (status, message) => new ServerMessageError(message ?? '', status));
      if (turn !== asked.current) return;
      setPage((current) => (before && current ? { entries: [...current.entries, ...next.entries], next: next.next } : next));
    } catch (err) {
      if (turn !== asked.current) return;
      console.error('[admin] Loading the log failed:', err instanceof Error ? err.name : 'unknown');
      // Entries of the filter before would pass for those of this one
      if (!before) setPage(null);
      setFailed({ filter: wanted, before });
    } finally {
      if (turn === asked.current) setBusy(false);
    }
  };

  const time = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  const filterLabels = { all: text.filterAll, user: text.filterUser, campaign: text.filterCampaign, system: text.filterSystem } as const;
  return (
    <div className="space-y-3">
      <SegmentedControl
        className="realm-segmented--filter"
        label={text.filter}
        value={filter}
        options={AUDIT_FILTERS.map((value) => ({ value, label: filterLabels[value] }))}
        onChange={(value) => {
          setFilter(value);
          void load(value, null);
        }}
      />
      <p className="text-xs">{text.intro}</p>
      {page && page.entries.length === 0 && !failed && <p className="text-sm text-fg-secondary">{text.empty}</p>}
      {page && page.entries.length > 0 && (
        <div role="table" aria-label={text.table} aria-busy={busy} className="realm-admin-table realm-admin-table--log text-xs">
          <div role="rowgroup" className="sr-only lg:not-sr-only">
            <div role="row" className="px-4 text-2xs text-fg-secondary">
              <span role="columnheader">{text.colTimestamp}</span>
              <span role="columnheader">{text.colAdmin}</span>
              <span role="columnheader">{text.colAction}</span>
              <span role="columnheader">{text.colTarget}</span>
              <span role="columnheader">{text.colDetails}</span>
            </div>
          </div>
          <div role="rowgroup" className="realm-surface realm-list-rule px-4">
            {page.entries.map((entry) => (
              <div role="row" key={entry.id}>
                <div role="cell" className="order-1 text-fg-secondary lg:order-none lg:text-fg">
                  <time dateTime={entry.at} suppressHydrationWarning>
                    {time.format(new Date(entry.at))}
                  </time>
                </div>
                <div role="cell" className="order-1 text-right text-fg-secondary lg:order-none lg:text-left lg:text-fg">
                  {entry.admin}
                </div>
                <div role="cell" className="col-span-2 lg:col-span-1">
                  <strong>{entry.action}</strong>
                </div>
                <div role="cell" className="col-span-2 empty:hidden lg:col-span-1 lg:empty:block">
                  {entry.target}
                </div>
                <div role="cell" className="col-span-2 text-fg-secondary empty:hidden lg:col-span-1 lg:empty:block">
                  {entry.details}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {failed && (
        <Alert
          tone="danger"
          action={
            <Button size="sm" variant="ghost" onClick={() => void load(failed.filter, failed.before)}>
              {labels.retry}
            </Button>
          }
        >
          {text.loadFailed}
        </Alert>
      )}
      {page?.next && !failed && (
        <div className="text-center">
          <Button variant="ghost" busy={busy} onClick={() => void load(filter, page.next)}>
            {labels.more}
          </Button>
        </div>
      )}
    </div>
  );
}
