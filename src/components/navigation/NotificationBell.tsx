/**
 * NotificationBell: the in-app notifications of the signed-in user
 * (phase 13) next to the profile menu. The badge counts unread entries;
 * the panel lists the latest ones and marks them read when opened. New
 * notifications arrive through the user's change signals. Members remove
 * single entries or clear all (plan 20261220, phase 7): the entries hide at
 * once and are deleted when the undo toast leaves without "Undo".
 */
import { apiFetch } from '../../lib/api/request';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Icon from '../base/Icon';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { notificationListWire, type ClearRequest, type NotificationItem, type NotificationList } from '../../lib/notifications/model';
import type { TranslationDictionary } from '../../i18n/en';
import { fetchWire } from '../../lib/api/client';
import { showToast, showUndoToast } from '../../lib/ui/toast';

interface Props {
  labels: TranslationDictionary['notifications'];
  locale: string;
}

/** A removal waiting for its undo toast to leave */
interface PendingClear {
  body: ClearRequest;
  hides: (item: NotificationItem) => boolean;
}

/** The list without entries waiting to be removed; after "clear all" only the remaining entries count as unread */
function withoutPending(list: NotificationList, pending: readonly PendingClear[]): NotificationList {
  if (pending.length === 0) return list;
  const hidden = (item: NotificationItem) => pending.some((entry) => entry.hides(item));
  const items = list.items.filter((item) => !hidden(item));
  const unread = pending.some((entry) => 'all' in entry.body)
    ? items.filter((item) => !item.read).length
    : Math.max(0, list.unread - list.items.filter((item) => hidden(item) && !item.read).length);
  return { items, unread };
}

const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '');

export default function NotificationBell({ labels, locale }: Props) {
  const [list, setList] = useState<NotificationList>({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const pending = useRef<PendingClear[]>([]);

  const load = useCallback(async () => {
    try {
      const loaded = await fetchWire('/api/notifications', undefined, notificationListWire, (status) => new Error(String(status)));
      setList(withoutPending(loaded, pending.current));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useRealtime(null, ['notifications'], () => void load());

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const markRead = async (body: { ids: string[] } | { all: true }) => {
    const ids = 'ids' in body ? new Set(body.ids) : null;
    setList((current) => ({
      items: current.items.map((item) => (!ids || ids.has(item.id) ? { ...item, read: true } : item)),
      unread: ids ? Math.max(0, current.unread - current.items.filter((item) => ids.has(item.id) && !item.read).length) : 0,
    }));
    await apiFetch('/api/notifications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined);
  };

  /** Deletes a pending removal once; `keepalive` lets it finish while the page unloads */
  const commit = useCallback(
    async (entry: PendingClear, keepalive = false) => {
      if (!pending.current.includes(entry)) return;
      pending.current = pending.current.filter((other) => other !== entry);
      try {
        const response = await apiFetch('/api/notifications', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry.body), keepalive });
        if (!response.ok) throw new Error(String(response.status));
      } catch (err) {
        if (keepalive) return;
        console.error('[notifications] Removing failed:', err);
        showToast(labels.clearFailed, 'danger');
      }
      if (!keepalive) void load();
    },
    [labels.clearFailed, load],
  );

  useEffect(() => {
    const flush = () => {
      for (const entry of pending.current) void commit(entry, true);
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [commit]);

  const clear = (body: ClearRequest) => {
    const until = 'all' in body ? Date.parse(body.until) : 0;
    const ids = 'ids' in body ? new Set(body.ids) : null;
    const entry: PendingClear = { body, hides: (item) => (ids ? ids.has(item.id) : Date.parse(item.createdAt) <= until) };
    pending.current = [...pending.current, entry];
    setList((current) => withoutPending(current, [entry]));
    showUndoToast(
      'all' in body ? labels.cleared : labels.removed,
      () => {
        pending.current = pending.current.filter((other) => other !== entry);
        void load();
      },
      'success',
      () => void commit(entry),
    );
  };

  const newest = list.items[0]?.createdAt;

  const time = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const ago = (iso: string) => {
    const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
    if (Math.abs(minutes) < 60) return time.format(minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 24) return time.format(hours, 'hour');
    return time.format(Math.round(hours / 24), 'day');
  };
  const text = (item: NotificationItem) =>
    fill(labels.kinds[item.kind], {
      actor: item.actorName ?? labels.someone,
      campaign: item.campaignTitle ?? labels.formerCampaign,
      severity: item.logSeverity ? labels.logSeverities[item.logSeverity] : labels.logSeverities.warning,
    });

  const badge = list.unread > 99 ? '99+' : String(list.unread);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        className="realm-notification-trigger realm-dropdown-trigger"
        aria-label={list.unread > 0 ? fill(labels.unreadLabel, { count: String(list.unread) }) : labels.title}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="bell" />
        {list.unread > 0 && <span className="realm-notification-badge">{badge}</span>}
      </button>
      {open && (
        <div id={panelId} className="realm-notification-panel realm-dropdown-menu" role="region" aria-label={labels.title}>
          <div className="flex items-center justify-between gap-2 border-b border-line-subtle px-3 py-2">
            <span className="font-serif text-sm font-semibold text-heading">{labels.title}</span>
            <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
              {list.unread > 0 && (
                <button type="button" className="realm-details-link inline-flex items-center gap-1 text-2xs" onClick={() => void markRead({ all: true })}>
                  <Icon name="check-check" />
                  {labels.markAllRead}
                </button>
              )}
              {newest && (
                <button type="button" className="realm-details-link inline-flex items-center gap-1 text-2xs" onClick={() => clear({ all: true, until: newest })}>
                  <Icon name="trash" />
                  {labels.clearAll}
                </button>
              )}
            </span>
          </div>
          {failed && list.items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-fg-muted">{labels.loadFailed}</p>
          ) : list.items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-fg-muted">{labels.empty}</p>
          ) : (
            <ul className="max-h-96 overflow-y-auto py-1">
              {list.items.map((item) => {
                const content = (
                  <>
                    <span className={`realm-notification-dot ${item.read ? 'is-read' : ''}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-xs ${item.read ? 'text-fg-secondary' : 'text-fg'}`}>{text(item)}</span>
                      <span className="block text-2xs text-fg-muted">
                        {!item.read && <span className="sr-only">{labels.unread}: </span>}
                        {ago(item.createdAt)}
                      </span>
                    </span>
                  </>
                );
                return (
                  <li key={item.id} className="realm-notification-row">
                    {item.href ? (
                      <a
                        href={item.href}
                        className="realm-notification-item"
                        onClick={() => {
                          if (!item.read) void markRead({ ids: [item.id] });
                        }}
                      >
                        {content}
                      </a>
                    ) : (
                      <button type="button" className="realm-notification-item text-left" onClick={() => !item.read && void markRead({ ids: [item.id] })}>
                        {content}
                      </button>
                    )}
                    <button type="button" className="realm-notification-remove" aria-label={labels.remove} title={labels.remove} onClick={() => clear({ ids: [item.id] })}>
                      <Icon name="close" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
