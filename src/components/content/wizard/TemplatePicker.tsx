/**
 * Search over the SRD entries of one kind; picking one loads its full data
 * from the rules files (lib/srd/entries.ts) as the template of a content wizard.
 */
import { useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import SrdNotice from '../SrdNotice';
import { searchable } from '../../../lib/ui/searchable';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/content';
import '../../../i18n/parts/library';
import { localize, type ContentKind, type LocalizedText } from '../../../lib/srd/content';
import type { SrdIndexEntry } from '../../../lib/campaignContent/resolve';
import { srdEntry } from '../../../lib/srd/entries';

export interface SrdTemplate {
  kind: ContentKind;
  slug: string;
  name: LocalizedText;
  description: LocalizedText;
  data: Record<string, unknown>;
}

/** Never names the entry to the server: the wizard also loads what encrypted content refers to ([SEC-1]) */
export async function fetchSrdTemplate(kind: ContentKind, slug: string): Promise<SrdTemplate> {
  const entry = await srdEntry(kind, slug);
  if (!entry) throw new Error('No such SRD entry');
  return { kind, slug, name: entry.name, description: entry.description, data: entry.data };
}

const RESULT_LIMIT = 24;

interface TemplatePickerProps {
  entries: readonly SrdIndexEntry[];
  selected: string | null;
  locale: string;
  dictionary: TranslationDictionary;
  /** Small facts next to the name (challenge rating, spell level) */
  facts?: (entry: SrdIndexEntry) => string;
  onApply: (template: SrdTemplate) => void;
}

export default function TemplatePicker({ entries, selected, locale, dictionary, facts, onApply }: TemplatePickerProps) {
  const t = dictionary.contentWizard.template;
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  const monsters = entries.length > 0 && entries.every((entry) => entry.kind === 'monster');
  const labels = monsters ? { search: t.search, results: t.results, noResults: t.noResults } : { search: t.searchEntry, results: t.resultsEntry, noResults: t.noResultsEntry };

  const results = useMemo(() => {
    const needle = searchable(query.trim());
    return entries
      .filter((entry) => !needle || Object.values(entry.name).some((value) => searchable(value).includes(needle)))
      .sort((a, b) => collator.compare(localize(a.name, locale), localize(b.name, locale)))
      .slice(0, RESULT_LIMIT);
  }, [entries, query, collator, locale]);

  const pick = async (entry: SrdIndexEntry) => {
    setLoading(entry.slug);
    setFailed(false);
    try {
      onApply(await fetchSrdTemplate(entry.kind, entry.slug));
    } catch (err) {
      console.error('[content] Loading the template failed:', err);
      setFailed(true);
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="space-y-3">
      <SearchField label={labels.search} value={query} onChange={setQuery} clearLabel={dictionary.ui.clearSearch} />
      {failed && <Alert tone="danger">{dictionary.contentManager.detailsFailed}</Alert>}
      {results.length === 0 ? (
        <p className="text-xs text-fg-muted">{labels.noResults}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2" aria-label={labels.results}>
          {results.map((entry) => {
            const active = entry.slug === selected;
            return (
              <li key={entry.slug}>
                <button
                  type="button"
                  className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm ${
                    active ? 'border-line-accent bg-brand/10 text-fg' : 'border-line-subtle bg-surface text-fg-secondary hover:bg-surface-hover'
                  }`}
                  aria-pressed={active}
                  disabled={loading !== null}
                  onClick={() => void pick(entry)}
                >
                  <span className="min-w-0 truncate">{localize(entry.name, locale)}</span>
                  <span className="flex shrink-0 items-center gap-2 text-2xs text-fg-muted">
                    {loading === entry.slug ? <Icon name="loader" className="animate-spin text-accent" /> : active && <Icon name="check" className="text-accent" />}
                    {facts?.(entry)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {/* Templates copy SRD text into campaign content (audit WP-07) */}
      <SrdNotice dictionary={dictionary} />
    </div>
  );
}
