/**
 * What the campaign disabled: SRD entries, variants and own content, each to
 * be enabled again (plan section 7.5). Editing and deleting stay in the
 * library.
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import EmptyArt from '../base/EmptyArt';
import PictureRow from '../base/PictureRow';
import LibraryPicture from './LibraryPicture';
import type { ContentWorkspace } from './workspace';
import { formatMessage } from '../../lib/ui/format';
import { compareLabels } from '../../lib/ui/collate';
import { localize } from '../../lib/srd/content';
import { disableKeyOf, enableEntries, type ResolvedEntry } from '../../lib/campaignContent/resolve';
import '../../i18n/parts/library';

interface DisabledTabProps {
  workspace: ContentWorkspace;
  entries: ResolvedEntry[];
}

export default function DisabledTab({ workspace, entries }: DisabledTabProps) {
  const { dictionary, locale } = workspace;
  const t = dictionary.contentManager;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const name = (entry: ResolvedEntry) => localize(entry.name, locale, ['en']);
  const sorted = useMemo(
    () => [...entries].sort((a, b) => compareLabels(localize(a.name, locale, ['en']), localize(b.name, locale, ['en']), locale)),
    [entries, locale],
  );

  const enable = async (busyKey: string, keys: string[]) => {
    setBusy(busyKey);
    setError(false);
    try {
      await workspace.changeManifest((manifest) => enableEntries(manifest, keys));
    } catch (err) {
      console.error('[content] Enabling failed:', err);
      setError(true);
    } finally {
      setBusy(null);
    }
  };

  if (entries.length === 0) {
    return (
      <EmptyArt size="stage" title={t.disabledNone}>
        {t.disabledEmpty}
      </EmptyArt>
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <p className="text-sm text-fg-secondary">{t.disabledIntro}</p>
      {error && <Alert tone="danger">{t.actionFailed}</Alert>}
      <ul className="realm-surface realm-list-rule realm-picture-rows">
        {sorted.map((entry) => {
          const key = disableKeyOf(entry);
          return (
            <PictureRow
              key={key}
              picture={<LibraryPicture entry={entry} />}
              name={name(entry)}
              detail={entry.source === 'srd' ? t.kindTags[entry.kind] : <>{t.kindTags[entry.kind]}, <strong className="text-gold">{t.sourceTags[entry.source]}</strong></>}
              end={
                <Button size="sm" busy={busy === key} disabled={busy !== null} aria-label={formatMessage(t.enableLabel, { name: name(entry) })} onClick={() => void enable(key, [key])}>
                  {t.enable}
                </Button>
              }
            />
          );
        })}
      </ul>
      {entries.length > 1 && (
        <Button icon="rotate-ccw" busy={busy === 'all'} disabled={busy !== null} onClick={() => void enable('all', entries.map(disableKeyOf))}>
          {t.enableAll}
        </Button>
      )}
    </div>
  );
}
