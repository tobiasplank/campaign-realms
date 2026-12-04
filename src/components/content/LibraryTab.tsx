/**
 * Library tab of the DM content area: the effective content of the
 * campaign with search and filters. SRD entries can be removed from the
 * campaign, variants reset to their original, own content deleted.
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import ConfirmButton from '../base/ConfirmButton';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import SegmentedControl from '../base/SegmentedControl';
import EntryDetail from './EntryDetail';
import { formatChallengeRating } from './StatBlock';
import { searchable, type ContentWorkspace } from './workspace';
import { formatMessage } from '../../lib/ui/format';
import { localize } from '../../lib/srd/content';
import { deleteCampaignContent } from '../../lib/campaignContent/client';
import { excludeSrdEntries, forgetContent, LIBRARY_KINDS, type LibraryKind, type ResolvedEntry, type ResolvedSource } from '../../lib/campaignContent/resolve';

const PAGE_SIZE = 50;

type SourceFilter = 'all' | ResolvedSource;

interface LibraryTabProps {
  workspace: ContentWorkspace;
  entries: ResolvedEntry[];
}

const SOURCE_VARIANT = { srd: 'neutral', campaign: 'primary', variant: 'gold' } as const;

export default function LibraryTab({ workspace, entries }: LibraryTabProps) {
  const { dictionary, locale, library } = workspace;
  const t = dictionary.contentManager;
  const rules = dictionary.rules;
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<LibraryKind | null>(null);
  const [source, setSource] = useState<SourceFilter>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  const name = (entry: ResolvedEntry) => localize(entry.name, locale, ['en']);

  const counts = useMemo(() => {
    const result = new Map<LibraryKind, number>();
    for (const entry of entries) result.set(entry.kind, (result.get(entry.kind) ?? 0) + 1);
    return result;
  }, [entries]);

  const filtered = useMemo(() => {
    const needle = searchable(query.trim());
    return entries
      .filter((entry) => (kind ? entry.kind === kind : true))
      .filter((entry) => (source === 'all' ? true : entry.source === source))
      .filter((entry) => !needle || Object.values(entry.name).some((value) => searchable(value).includes(needle)))
      .sort((a, b) => collator.compare(localize(a.name, locale, ['en']), localize(b.name, locale, ['en'])));
  }, [entries, kind, source, query, collator, locale]);

  const facts = (entry: ResolvedEntry): string => {
    const parts: string[] = [];
    if (entry.facts.level !== undefined) parts.push(entry.facts.level === 0 ? rules.cantrip : formatMessage(rules.spellLevel, { level: entry.facts.level }));
    if (entry.facts.school) parts.push(rules.spellSchools[entry.facts.school as keyof typeof rules.spellSchools] ?? entry.facts.school);
    if (entry.facts.challengeRating !== undefined) parts.push(formatMessage(t.challengeRating, { cr: formatChallengeRating(entry.facts.challengeRating) }));
    return parts.join(' · ');
  };

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setError(false);
    try {
      await action();
    } catch (err) {
      console.error('[content] Action failed:', err);
      setError(true);
    } finally {
      setBusy(null);
    }
  };

  const removeSrd = (entry: ResolvedEntry) =>
    run(entry.key, async () => {
      if (entry.srdKey) await workspace.changeManifest((manifest) => excludeSrdEntries(manifest, [entry.srdKey as string]));
    });

  // The manifest forgets the row first: if deleting fails, the row shows up again as own content
  const deleteEntry = (entry: ResolvedEntry) =>
    run(entry.key, async () => {
      const id = entry.contentId;
      if (!id) return;
      await workspace.changeManifest((manifest) => forgetContent(manifest, id));
      await deleteCampaignContent(workspace.campaignId, id);
      workspace.setLibrary((current) => ({ ...current, entries: current.entries.filter((row) => row.id !== id) }));
    });

  const kindOptions = LIBRARY_KINDS.filter((value) => counts.has(value));
  const shown = filtered.slice(0, limit);

  return (
    <div className="space-y-4">
      <Alert tone="info">{t.createLater}</Alert>
      {error && <Alert tone="danger">{t.actionFailed}</Alert>}

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <TextField
          label={t.search}
          value={query}
          onChange={(value) => {
            setQuery(value);
            setLimit(PAGE_SIZE);
          }}
          placeholder={t.searchPlaceholder}
        />
        <SegmentedControl<SourceFilter>
          label={t.sourceFilter}
          value={source}
          onChange={(value) => {
            setSource(value);
            setLimit(PAGE_SIZE);
          }}
          options={(['all', 'srd', 'campaign', 'variant'] as const).map((value) => ({ value, label: t.sources[value] }))}
        />
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t.kindFilter}>
        {[null, ...kindOptions].map((value) => (
          <Button
            key={value ?? 'all'}
            type="button"
            size="sm"
            variant={kind === value ? 'primary' : 'secondary'}
            aria-pressed={kind === value}
            onClick={() => {
              setKind(value);
              setLimit(PAGE_SIZE);
            }}
          >
            {value ? `${t.kinds[value]} (${counts.get(value) ?? 0})` : t.allKinds}
          </Button>
        ))}
      </div>

      <p className="text-2xs text-fg-muted" aria-live="polite">
        {formatMessage(t.count, { shown: shown.length, total: filtered.length })}
      </p>

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-line-subtle bg-surface px-4 py-6 text-center text-sm text-fg-muted">{t.empty}</p>
      ) : (
        <ul className="divide-y divide-line-subtle overflow-hidden rounded-xl border border-line bg-surface">
          {shown.map((entry) => {
            const expanded = open === entry.key;
            const payload = entry.contentId ? library.entries.find((row) => row.id === entry.contentId)?.payload : undefined;
            const detailId = `content-detail-${entry.key.replace(/[^a-z0-9-]/gi, '-')}`;
            return (
              <li key={entry.key}>
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-surface-hover"
                  aria-expanded={expanded}
                  aria-controls={detailId}
                  onClick={() => setOpen(expanded ? null : entry.key)}
                >
                  <span className="min-w-0 flex-1 font-medium text-fg">{name(entry)}</span>
                  <span className="text-2xs text-fg-muted">{facts(entry)}</span>
                  <Tag>{t.kindTags[entry.kind]}</Tag>
                  <Tag variant={SOURCE_VARIANT[entry.source]}>{t.sourceTags[entry.source]}</Tag>
                  {entry.visibility && <Tag>{t.visibility[entry.visibility]}</Tag>}
                  <Icon name="chevron-down" className={`text-fg-muted transition-transform ${expanded ? 'rotate-180' : ''}`} />
                </button>
                {expanded && (
                  <div id={detailId} className="space-y-4 border-t border-line-subtle bg-surface-sunken/40 px-4 py-4">
                    <EntryDetail entry={entry} payload={payload} locale={locale} dictionary={dictionary} />
                    <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-3">
                      {entry.source === 'srd' && (
                        <>
                          <ConfirmButton
                            variant="danger"
                            icon="ban"
                            confirmLabel={t.removeConfirm}
                            busy={busy === entry.key}
                            disabled={busy !== null}
                            onConfirm={() => removeSrd(entry)}
                          >
                            {t.remove}
                          </ConfirmButton>
                          <p className="text-2xs text-fg-muted">{t.removeHint}</p>
                        </>
                      )}
                      {entry.source !== 'srd' && (
                        <ConfirmButton
                          variant="danger"
                          icon={entry.source === 'variant' ? 'rotate-ccw' : 'trash'}
                          confirmLabel={entry.source === 'variant' ? t.resetConfirm : t.deleteConfirm}
                          busy={busy === entry.key}
                          disabled={busy !== null}
                          onConfirm={() => deleteEntry(entry)}
                        >
                          {entry.source === 'variant' ? t.resetVariant : t.deleteContent}
                        </ConfirmButton>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {filtered.length > shown.length && (
        <Button variant="secondary" size="sm" icon="chevron-down" onClick={() => setLimit(limit + PAGE_SIZE)}>
          {t.showMore}
        </Button>
      )}
    </div>
  );
}
