/**
 * Search over the SRD entries of one kind; picking one loads its full data
 * from the rules files (lib/srd/entries.ts) as the template of a content wizard.
 */
import { useMemo, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import ChoiceRows from '../../base/ChoiceRows';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import LibraryPicture from '../LibraryPicture';
import SrdNotice from '../SrdNotice';
import { searchable } from '../../../lib/ui/searchable';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/content';
import '../../../i18n/parts/library';
import '../../../styles/library.css';
import { localize, type ContentKind, type LocalizedText } from '../../../lib/srd/content';
import { srdKey, type SrdIndexEntry } from '../../../lib/campaignContent/resolve';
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
/** The row that starts without a template */
const BLANK = '';

interface TemplatePickerProps {
  entries: readonly SrdIndexEntry[];
  selected: string | null;
  locale: string;
  dictionary: TranslationDictionary;
  /** Small facts below the name (challenge rating, spell level) */
  facts?: (entry: SrdIndexEntry) => string;
  onApply: (template: SrdTemplate) => void;
  /** Starting without a template, the first row */
  blank?: { label: string; onPick: () => void };
}

export default function TemplatePicker({ entries, selected, locale, dictionary, facts, onApply, blank }: TemplatePickerProps) {
  const t = dictionary.contentWizard.template;
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Arrow keys run through the rows: only the last one chosen counts
  const asked = useRef<string | null>(null);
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

  const pick = async (slug: string) => {
    setFailed(false);
    asked.current = slug;
    const entry = entries.find((other) => other.slug === slug);
    if (!entry) {
      setLoading(null);
      if (slug === BLANK) blank?.onPick();
      return;
    }
    setLoading(slug);
    try {
      const template = await fetchSrdTemplate(entry.kind, slug);
      if (asked.current === slug) onApply(template);
    } catch (err) {
      console.error('[content] Loading the template failed:', err);
      if (asked.current === slug) setFailed(true);
    } finally {
      if (asked.current === slug) setLoading(null);
    }
  };

  // Searching looks for an entry, the blank start stays out of its way
  const rows = [
    ...(blank && !query.trim() ? [{ value: BLANK, label: blank.label, detail: t.blankHint, picture: <span className="realm-library__picture realm-picture-rows__picture text-fg-muted" aria-hidden="true"><Icon name="plus" /></span> }] : []),
    ...results.map((entry) => ({ value: entry.slug, label: localize(entry.name, locale), detail: facts?.(entry) || undefined, picture: <LibraryPicture entry={{ kind: entry.kind, srdKey: srdKey(entry.kind, entry.slug), facts: entry.facts }} /> })),
  ];

  return (
    <div className="space-y-4 hyphens-auto">
      <SearchField label={labels.search} value={query} onChange={setQuery} clearLabel={dictionary.ui.clearSearch} />
      {failed && <Alert tone="danger">{dictionary.contentManager.detailsFailed}</Alert>}
      {rows.length === 0 ? (
        <p className="text-xs text-fg-muted">{labels.noResults}</p>
      ) : (
        <ChoiceRows label={labels.results} hideLabel value={loading ?? selected ?? (blank ? BLANK : null)} options={rows} onChange={(slug) => void pick(slug)} hint={selected ? t.applied : undefined} />
      )}
      {/* Templates copy SRD text into campaign content (audit WP-07) */}
      <SrdNotice dictionary={dictionary} />
    </div>
  );
}
