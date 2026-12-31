/**
 * SRD entries removed from the campaign, with restore (plan section 7.5).
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import EmptyArt from '../base/EmptyArt';
import PictureRow from '../base/PictureRow';
import LibraryPicture from './LibraryPicture';
import type { ContentWorkspace } from './workspace';
import { formatMessage } from '../../lib/ui/format';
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
    return (
      <EmptyArt size="stage" title={t.removedNone}>
        {t.removedEmpty}
      </EmptyArt>
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <p className="text-sm text-fg-secondary">{t.removedIntro}</p>
      {error && <Alert tone="danger">{t.actionFailed}</Alert>}
      <ul className="realm-surface realm-list-rule realm-picture-rows">
        {sorted.map((entry) => {
          const key = srdKey(entry.kind, entry.slug);
          return (
            <PictureRow
              key={key}
              picture={<LibraryPicture entry={{ kind: entry.kind, srdKey: key, facts: entry.facts }} />}
              name={name(entry)}
              detail={t.kindTags[entry.kind]}
              end={
                <Button size="sm" busy={busy === key} disabled={busy !== null} aria-label={formatMessage(t.restoreLabel, { name: name(entry) })} onClick={() => void restore(key, [key])}>
                  {t.restore}
                </Button>
              }
            />
          );
        })}
      </ul>
      {removed.length > 1 && (
        <Button icon="rotate-ccw" busy={busy === 'all'} disabled={busy !== null} onClick={() => void restore('all', removed.map((entry) => srdKey(entry.kind, entry.slug)))}>
          {t.restoreAll}
        </Button>
      )}
    </div>
  );
}
