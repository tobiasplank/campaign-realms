/**
 * SRD entries removed from the campaign, with restore (plan section 7.5).
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Tag from '../base/Tag';
import type { ContentWorkspace } from './workspace';
import { localize } from '../../lib/srd/content';
import { restoreSrdEntries, srdKey, type SrdIndexEntry } from '../../lib/campaignContent/resolve';
import '../../i18n/parts/library';

interface RemovedTabProps {
  workspace: ContentWorkspace;
  removed: SrdIndexEntry[];
}

export default function RemovedTab({ workspace, removed }: RemovedTabProps) {
  const { dictionary, locale } = workspace;
  const t = dictionary.contentManager;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  const name = (entry: SrdIndexEntry) => localize(entry.name, locale, ['en']);
  const sorted = useMemo(
    () => [...removed].sort((a, b) => collator.compare(localize(a.name, locale, ['en']), localize(b.name, locale, ['en']))),
    [removed, collator, locale],
  );

  const restore = async (busyKey: string, keys: string[]) => {
    setBusy(busyKey);
    setError(false);
    try {
      await workspace.changeManifest((manifest) => restoreSrdEntries(manifest, keys));
    } catch (err) {
      console.error('[content] Restoring failed:', err);
      setError(true);
    } finally {
      setBusy(null);
    }
  };

  if (removed.length === 0) {
    return <p className="rounded-xl border border-line-subtle realm-surface px-4 py-6 text-center text-sm text-fg-muted">{t.removedEmpty}</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-fg-secondary">{t.removedIntro}</p>
        <Button
          variant="secondary"
          size="sm"
          icon="rotate-ccw"
          busy={busy === 'all'}
          disabled={busy !== null}
          onClick={() => void restore('all', removed.map((entry) => srdKey(entry.kind, entry.slug)))}
        >
          {t.restoreAll}
        </Button>
      </div>
      {error && <Alert tone="danger">{t.actionFailed}</Alert>}
      <ul className="divide-y divide-line-subtle overflow-hidden rounded-xl border border-line realm-surface">
        {sorted.map((entry) => {
          const key = srdKey(entry.kind, entry.slug);
          return (
            <li key={key} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1 font-medium text-fg">{name(entry)}</span>
              <Tag>{t.kindTags[entry.kind]}</Tag>
              <Button variant="ghost" size="sm" icon="rotate-ccw" busy={busy === key} disabled={busy !== null} onClick={() => void restore(key, [key])}>
                {t.restore}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
