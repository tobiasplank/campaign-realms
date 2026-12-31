/**
 * Library tab of the DM content area: the effective content of the
 * campaign with search, groups and filters. Look: plan
 * 20261230_plan_redesign_foundation.md, stage 10: with room the groups, the
 * list and the open entry stand beside each other, otherwise an entry opens
 * in the drawer ([UI-2]).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { later } from '../base/Later';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import EmptyArt from '../base/EmptyArt';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import SearchField from '../base/SearchField';
import { tabPanelProps } from '../base/Tabs';
import AiTag from '../campaign/assistant/AiTag';
import LibraryFilters, { FilterDialog, type KindFilter, type SourceFilter } from './LibraryFilters';
import { LIBRARY_BESIDE, LIBRARY_GROUP_IDS, LIBRARY_GROUPS, LIBRARY_PAGE, type LibraryGroup } from './libraryGroups';
import LibraryPicture from './LibraryPicture';
import { formatChallengeRating } from './statBlockLines';
import { useUnlockTargets } from './UnlockEditor';
import type { ContentWorkspace } from './workspace';
import { compareLabels } from '../../lib/ui/collate';
import { searchable } from '../../lib/ui/searchable';
import { formatMessage } from '../../lib/ui/format';
import { useWide } from '../../lib/ui/useWide';
import { localize } from '../../lib/srd/content';
import type { LibraryKind, ResolvedEntry } from '../../lib/campaignContent/resolve';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/content';
import '../../i18n/parts/library';
import '../../styles/library.css';
import '../../styles/campaign.css';

// Loaded when it is shown (fix plan S8)
const LibraryEntry = later(() => import('./LibraryEntry'), { spinner: true });

interface LibraryTabProps {
  workspace: ContentWorkspace;
  entries: ResolvedEntry[];
  /** The tabs of the page, which stand above the groups */
  tabs: ReactNode;
  /** The own content a link asks for: open from the start */
  wanted: string | null;
  onCreate: () => void;
}

export default function LibraryTab({ workspace, entries, tabs, wanted, onCreate }: LibraryTabProps) {
  const { dictionary, locale, library } = workspace;
  const t = dictionary.contentManager;
  const rules = dictionary.rules;
  const wide = useWide(LIBRARY_BESIDE);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<LibraryGroup>('all');
  const [kind, setKind] = useState<KindFilter>('all');
  const [source, setSource] = useState<SourceFilter>('all');
  const [limit, setLimit] = useState(LIBRARY_PAGE);
  const [open, setOpen] = useState<string | null>(() => entries.find((entry) => entry.contentId !== undefined && entry.contentId === wanted)?.key ?? null);
  const [filtering, setFiltering] = useState(false);
  const targets = useUnlockTargets(workspace.campaignId, workspace.keys, workspace.identity, locale, dictionary.characters.card.unnamed);

  const name = (entry: ResolvedEntry) => localize(entry.name, locale, ['en']);
  const counts = useMemo(() => {
    const result = new Map<LibraryKind, number>();
    for (const entry of entries) result.set(entry.kind, (result.get(entry.kind) ?? 0) + 1);
    return result;
  }, [entries]);
  const sorted = useMemo(() => [...entries].sort((a, b) => compareLabels(localize(a.name, locale, ['en']), localize(b.name, locale, ['en']), locale)), [entries, locale]);

  const filtered = useMemo(() => {
    const needle = searchable(query.trim());
    const kinds: readonly LibraryKind[] = LIBRARY_GROUPS[group].kinds;
    return sorted
      .filter((entry) => (kind === 'all' ? kinds.includes(entry.kind) : entry.kind === kind))
      .filter((entry) => source === 'all' || entry.source === source)
      .filter((entry) => !needle || Object.values(entry.name).some((value) => searchable(value).includes(needle)));
  }, [sorted, group, kind, source, query]);
  const shown = filtered.slice(0, limit);

  /** Every change of what is listed starts at the first page again */
  const list = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setLimit(LIBRARY_PAGE);
  };
  const chooseGroup = list((next: LibraryGroup) => {
    setGroup(next);
    setKind('all');
  });
  const reset = list(() => {
    setQuery('');
    setGroup('all');
    setKind('all');
    setSource('all');
  });

  const facts = (entry: ResolvedEntry): string => {
    const parts: string[] = [];
    if (LIBRARY_GROUPS[group].kinds.length > 1 && kind === 'all') parts.push(t.kindTags[entry.kind]);
    if (entry.facts.level !== undefined) parts.push(entry.facts.level === 0 ? rules.cantrip : formatMessage(rules.spellLevel, { level: entry.facts.level }));
    if (entry.facts.school) parts.push(rules.spellSchools[entry.facts.school as keyof typeof rules.spellSchools] ?? entry.facts.school);
    if (entry.facts.challengeRating !== undefined) parts.push(formatMessage(t.challengeRating, { cr: formatChallengeRating(entry.facts.challengeRating) }));
    return parts.join(', ');
  };
  const unlocked = library.ruleset.manifest.characterOptions;
  const detail = (entry: ResolvedEntry) => {
    const plain = facts(entry);
    if (entry.source === 'srd') return plain;
    const forCharacters = entry.source === 'campaign' && entry.contentId !== undefined && Object.hasOwn(unlocked, entry.contentId);
    const readers = [entry.visibility && t.readers[entry.visibility], forCharacters && t.forCharacters].filter(Boolean).join(', ');
    return (
      <>
        {plain && `${plain}, `}
        <strong className="text-gold">{t.sourceTags[entry.source]}</strong>
        {readers && `, ${readers}`}
      </>
    );
  };
  const aiOf = (entry: ResolvedEntry) => (entry.contentId ? library.entries.find((row) => row.id === entry.contentId)?.payload.ai : undefined);

  // Beside the list there is always something open; the drawer opens only when asked
  const openEntry = (open === null ? undefined : filtered.find((entry) => entry.key === open)) ?? (wide ? shown.at(0) : undefined);
  const entryParts = openEntry && <LibraryEntry key={openEntry.key} workspace={workspace} entry={openEntry} name={name(openEntry)} targets={targets} />;

  const kindsHere = LIBRARY_GROUPS[group].kinds.filter((value) => counts.has(value));
  const filters = { dictionary, kinds: group === 'all' ? [] : kindsHere, kind, onKind: list(setKind), source, onSource: list(setSource) };
  const narrowed = [source !== 'all' && t.sources[source], kind !== 'all' && t.kinds[kind]].filter((word) => word !== false);
  const newContent = (className: string) => (
    <div className={className}>
      <Button variant="primary" icon="plus" className="max-sm:w-full sm:max-lg:w-80" aria-haspopup="dialog" onClick={onCreate}>
        {t.create.title}
      </Button>
    </div>
  );

  return (
    <div className="realm-library">
      <div className="realm-module-top">
        <div className="realm-module-search">
          <SearchField label={t.search} hideLabel value={query} onChange={list(setQuery)} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />
        </div>
        {newContent('max-lg:hidden')}
      </div>

      <div className="realm-library__tabs">{tabs}</div>
      <div className="realm-library__rail">
        <div className="realm-library__groups" role="group" aria-label={t.groupsLabel}>
          {LIBRARY_GROUP_IDS.map((id) => {
            const total = LIBRARY_GROUPS[id].kinds.reduce((sum, value) => sum + (counts.get(value) ?? 0), 0);
            return (
              <button key={id} type="button" aria-pressed={group === id} onClick={() => chooseGroup(id)}>
                <Icon name={LIBRARY_GROUPS[id].icon} />
                <span className={group === id ? 'realm-chosen' : undefined}>{t.groups[id]}</span>
                {wide && <span className="realm-library__count">{total}</span>}
              </button>
            );
          })}
        </div>
        {wide && <LibraryFilters {...filters} />}
      </div>

      <div {...tabPanelProps('content', 'library', true)} className="realm-library__panel">
        <div className="realm-library__list">
          <div className="realm-library__bar">
            <p className="text-2xs text-fg-secondary" aria-live="polite">
              {formatMessage(t.count, { shown: shown.length, total: filtered.length })}
            </p>
            {!wide && (
              <Button size="sm" aria-haspopup="dialog" onClick={() => setFiltering(true)}>
                {narrowed.length > 0 ? narrowed.join(', ') : t.filterTitle}
              </Button>
            )}
          </div>
          {filtered.length === 0 ? (
            <EmptyArt size="stage" title={t.emptyTitle} titleAs="h3" more={<Button onClick={() => reset(undefined)}>{t.resetFilters}</Button>}>
              {t.empty}
            </EmptyArt>
          ) : (
            <ul className="realm-surface realm-list-rule realm-picture-rows">
              {shown.map((entry) => (
                <PictureRow
                  key={entry.key}
                  picture={<LibraryPicture entry={entry} />}
                  name={name(entry)}
                  detail={detail(entry)}
                  current={wide && entry === openEntry}
                  onOpen={() => setOpen(entry.key)}
                  end={
                    <>
                      <AiTag lang={locale} marked={aiOf(entry)} />
                      <Icon name="chevron-right" className="text-fg-muted" />
                    </>
                  }
                />
              ))}
            </ul>
          )}
          {filtered.length > shown.length && (
            <Button className="self-center" onClick={() => setLimit(limit + LIBRARY_PAGE)}>
              {t.showMore}
            </Button>
          )}
        </div>
        {wide && openEntry && (
          <section className="realm-library__open" aria-labelledby="library-open">
            <header className="realm-library__head">
              <LibraryPicture entry={openEntry} className="realm-library__picture--open" />
              <div className="min-w-0">
                <h2 id="library-open">{name(openEntry)}</h2>
                <p className="text-xs text-fg-secondary">{detail(openEntry)}</p>
              </div>
            </header>
            {entryParts}
          </section>
        )}
      </div>

      {!wide && (
        <DetailDrawer
          open={openEntry !== undefined}
          title={openEntry ? name(openEntry) : ''}
          note={openEntry && <p className="text-xs text-fg-secondary">{detail(openEntry)}</p>}
          picture={openEntry && <LibraryPicture entry={openEntry} />}
          onClose={() => setOpen(null)}
          closeLabel={dictionary.ui.close}
        >
          {entryParts}
        </DetailDrawer>
      )}
      {newContent('realm-module-new lg:hidden')}
      {filtering && <FilterDialog {...filters} count={filtered.length} onReset={() => reset(undefined)} onClose={() => setFiltering(false)} />}
    </div>
  );
}
