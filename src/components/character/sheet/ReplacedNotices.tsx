/**
 * Tells the player that a Dungeon Master made a real item of one of their
 * text items (plan 20261221_plan_next_stage/06_text_items.md, phase 3). Each
 * notice stays until it is closed, for two weeks at most; the browser
 * remembers only the ids of the closed ones.
 */
import { useEffect, useState } from 'react';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import type { InventoryChange } from '../../../lib/campaign/inventory';
import { replacedNotices } from '../../../lib/campaign/textReplace';
import { formatMessage } from '../../../lib/ui/format';

const CLOSED_KEY = 'realm-replaced-notices';
const CLOSED_MAX = 200;

function closedIds(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(CLOSED_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    // Blocked or damaged storage: the notices show again
    return [];
  }
}

interface ReplacedNoticesProps {
  changes: readonly InventoryChange[];
  /** Ids of changes that did not count */
  skipped: ReadonlySet<string>;
  /** When each exchange was written */
  replacedAt: ReadonlyMap<string, string>;
  /** Null while the player can't see the item yet: the notice waits for its name */
  labelOf: (ref: string) => string | null;
  dictionary: TranslationDictionary;
}

export default function ReplacedNotices({ changes, skipped, replacedAt, labelOf, dictionary }: ReplacedNoticesProps) {
  const t = dictionary.characters.equipment.textItems;
  const [closed, setClosed] = useState<string[] | null>(null);
  useEffect(() => setClosed(closedIds()), []);
  const shown = closed ? replacedNotices(changes, skipped, replacedAt, Date.now()).flatMap((notice) => {
    const label = closed.includes(notice.id) ? null : labelOf(notice.ref);
    return label ? [{ ...notice, label }] : [];
  }) : [];
  const close = (id: string) => {
    const next = [...closedIds(), id].slice(-CLOSED_MAX);
    setClosed(next);
    try {
      window.localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
    } catch {
      // Blocked storage: closed for this visit only
    }
  };
  if (shown.length === 0) return null;
  return (
    <div className="space-y-2" aria-live="polite">
      {shown.map((notice) => (
        <div key={notice.id} className="realm-alert" data-tone="success">
          <Icon name="sparkles" className="mt-0.5 shrink-0" />
          <span className="realm-alert__message grow">{formatMessage(t.nowIs, { item: notice.name, new: notice.label })}</span>
          <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm -my-1 shrink-0" aria-label={t.nowIsClose} title={t.nowIsClose} onClick={() => close(notice.id)}>
            <Icon name="close" />
          </button>
        </div>
      ))}
    </div>
  );
}
