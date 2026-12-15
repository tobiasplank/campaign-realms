/**
 * NotificationBell: the in-app notifications of the signed-in user
 * (phase 13) next to the profile menu. The badge counts unread entries;
 * the panel lists the latest ones and marks them read when opened. New
 * notifications arrive through the user's change signals.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Icon from '../base/Icon';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { notificationListWire, type NotificationItem, type NotificationList } from '../../lib/notifications/model';
import type { TranslationDictionary } from '../../i18n/en';
import { fetchWire } from '../../lib/api/client';

interface Props {
  labels: TranslationDictionary['notifications'];
  locale: string;
}

const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '');

export default function NotificationBell({ labels, locale }: Props) {
  const [list, setList] = useState<NotificationList>({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const load = useCallback(async () => {
    try {
      setList(await fetchWire('/api/notifications', undefined, notificationListWire, (status) => new Error(String(status))));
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
    await fetch('/api/notifications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined);
  };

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
            {list.unread > 0 && (
              <button type="button" className="realm-details-link inline-flex items-center gap-1 text-2xs" onClick={() => void markRead({ all: true })}>
                <Icon name="check-check" />
                {labels.markAllRead}
              </button>
            )}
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
                  <li key={item.id}>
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
                      <button type="button" className="realm-notification-item w-full text-left" onClick={() => !item.read && void markRead({ ids: [item.id] })}>
                        {content}
                      </button>
                    )}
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
