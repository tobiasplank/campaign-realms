/**
 * Personal catalog (plan section 7.6, phase 11b): the caller's content
 * across campaigns, grouped by lineage, with filters, collections and a
 * side-by-side view of the versions.
 *
 * The stored index is shown first; the sync then decrypts only rows that
 * changed and stores the index again when anything differs.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { withSrdNames } from '../base/withRules';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import EmptyArt from '../base/EmptyArt';
import Icon from '../base/Icon';
import { LoadingNote, PlaceholderRows } from '../base/Placeholder';
import SegmentedControl from '../base/SegmentedControl';
import OtherHits from '../base/OtherHits';
import SearchField from '../base/SearchField';
import IdentityGate from '../identity/IdentityGate';
import { usePageView } from '../navigation/usePageView';
import CatalogPicture, { useCatalogPictures } from './CatalogPicture';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/content';
import '../../i18n/parts/identity';
import '../../i18n/parts/library';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { otherHits, unfilteredHits } from '../../lib/ui/otherHits';
import { compareLabels } from '../../lib/ui/collate';
import { dismissToast, showLastingToast } from '../../lib/ui/toast';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { localize } from '../../lib/srd/content';
import type { Identity } from '../../lib/crypto/identity';
import type { SrdIndexEntry } from '../../lib/campaignContent/resolve';
import { groupCatalog, type CatalogGroup, type CatalogIndex } from '../../lib/catalog/model';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { loadStoredIndex, saveIndex, syncCatalog, type CampaignSource, type CatalogCampaign } from '../../lib/catalog/sync';
import { activeFilters, CATALOG_TABS, filterGroups, kindsOn, NO_FILTERS, onTab, tabOf, type CatalogTab } from '../../lib/catalog/view';
import '../../styles/catalog.css';

// Loaded when they are shown (fix plan S8)
const CatalogDetail = later(() => import('./CatalogDetail'), { spinner: true });
const CatalogFilter = later(() => import('./CatalogFilter'));
const CollectionManager = later(() => import('./CollectionManager'));

const PAGE_SIZE = 50;
/** The message that collections were not saved */
const SAVE_TOPIC = 'catalog-save';
/** From here on the open entry stands beside the list */
const BESIDE = '(min-width: 64rem)';

const listen = (onChange: () => void) => {
  const query = window.matchMedia(BESIDE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

interface CatalogProps {
  lang: Locale;
  userId: string;
  campaigns: CatalogCampaign[];
  srd: SrdIndexEntry[];
}

type Status = 'loading' | 'failed' | 'syncing' | 'ready';

/** Display name of a group: its first version's name, else the SRD name */
const groupName = (group: CatalogGroup, locale: string) => localize(group.members[0]?.name ?? group.srd?.name ?? {}, locale);

/** "Spell, SRD variant, 2 campaigns" */
function groupFacts(group: CatalogGroup, dictionary: TranslationDictionary): string {
  const t = dictionary.catalog;
  const count = new Set(group.members.map((member) => member.campaignId)).size;
  const readonly = group.members.every((member) => member.readonly);
  return [
    group.kind === 'note' ? t.noteTag : dictionary.contentManager.kindTags[group.kind],
    group.srd ? t.srdTag : !readonly && t.ownTag,
    formatMessage(count === 1 ? t.campaignsTag.one : t.campaignsTag.several, { count }),
  ]
    .filter(Boolean)
    .join(', ');
}

function CatalogView({ lang, campaigns, srd, identity }: Omit<CatalogProps, 'userId'> & { identity: Identity }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.catalog;
  useCatalogPictures();
  const beside = useSyncExternalStore(listen, () => window.matchMedia(BESIDE).matches);
  const [status, setStatus] = useState<Status>('loading');
  const waiting = useDelayedFlag(status === 'loading');
  const checking = useDelayedFlag(status === 'syncing');
  const [index, setIndex] = useState<CatalogIndex | null>(null);
  const [sources, setSources] = useState<Map<string, CampaignSource>>(new Map());
  const indexRef = useRef<CatalogIndex | null>(null);
  const revisionRef = useRef(0);
  // Saves run one after another, so each one builds on the previous revision
  const saving = useRef<Promise<void>>(Promise.resolve());

  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<CatalogTab>('all');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'filter' | 'collections' | null>(null);
  /** The row an entry was opened from gets the focus back */
  const focusBack = useRef<string | null>(null);

  const saveFailedText = t.indexSaveFailed;
  const retryText = t.retry;
  const persist = useCallback(
    function store(value: CatalogIndex) {
      saving.current = saving.current.then(async () => {
        try {
          const stored = await saveIndex(value, identity, revisionRef.current);
          revisionRef.current = stored.revision;
          dismissToast(SAVE_TOPIC);
        } catch (err) {
          console.error('[catalog] Saving the index failed:', err);
          // Stays in view wherever collections change: down in an entry, in the list or in the window of the collections
          showLastingToast((err instanceof ContentRequestError && err.message) || saveFailedText, { label: retryText, run: () => store(indexRef.current ?? value) }, 'danger', SAVE_TOPIC);
        }
      });
    },
    [identity, saveFailedText, retryText],
  );

  /** Brings the shown index up to date; the list stays visible meanwhile */
  const sync = useCallback(
    async (cached: CatalogIndex) => {
      setStatus('syncing');
      const result = await syncCatalog(campaigns, identity, cached);
      // Collections may have changed while the sync ran
      const next = { ...result.index, collections: indexRef.current?.collections ?? result.index.collections };
      indexRef.current = next;
      setIndex(next);
      setSources(result.sources);
      setStatus('ready');
      if (result.changed) persist(next);
    },
    [campaigns, identity, persist],
  );

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const stored = await loadStoredIndex(identity);
      revisionRef.current = stored.revision;
      indexRef.current = stored.index;
      setIndex(stored.index);
      await sync(stored.index);
    } catch (err) {
      console.error('[catalog] Loading the catalog failed:', err);
      setStatus('failed');
    }
  }, [identity, sync]);

  // After copying or transferring: the changed rows are decrypted again
  const refresh = useCallback(() => {
    if (!indexRef.current) return;
    sync(indexRef.current).catch((err) => {
      console.error('[catalog] Syncing the catalog failed:', err);
      setStatus('ready');
    });
  }, [sync]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeIndex = useCallback(
    (change: (value: CatalogIndex) => CatalogIndex) => {
      if (!indexRef.current) return;
      const next = change(indexRef.current);
      indexRef.current = next;
      setIndex(next);
      persist(next);
    },
    [persist],
  );

  const groups = useMemo(() => {
    if (!index) return [];
    return groupCatalog(srd, index.entries)
      .filter((group) => group.members.length > 0)
      .sort((a, b) => compareLabels(groupName(a, lang), groupName(b, lang), lang));
  }, [srd, index, lang]);

  const languages = useMemo(() => [...new Set(groups.flatMap((group) => group.members.flatMap((member) => Object.keys(member.name).filter((key) => member.name[key]))))].sort(), [groups]);

  const filtered = useMemo(() => filterGroups(groups, tab, query, filters, index?.collections ?? []), [groups, tab, query, filters, index]);

  // The first entry stands open beside the list, so the room there says something
  const openGroup = filtered.find((group) => group.lineageId === open) ?? (beside ? filtered[0] : undefined);
  const leavePage = usePageView(openGroup && !beside ? { title: groupName(openGroup, lang), intro: groupFacts(openGroup, dictionary) } : null, () => {
    focusBack.current = open;
    setOpen(null);
  });

  if (status === 'loading') {
    return (
      <div className="space-y-4">
        {waiting && <LoadingNote>{t.loading}</LoadingNote>}
        <PlaceholderRows count={6} className="h-20" />
      </div>
    );
  }
  if (status === 'failed' || !index) {
    return (
      <Alert tone="danger" title={t.loadFailedTitle}>
        {t.loadFailed}
        {/* Below the words: beside them a phone leaves three narrow lines */}
        <span className="mt-1 block">
          <Button variant="ghost" className="-ml-3" onClick={() => void load()}>
            {t.retry}
          </Button>
        </span>
      </Alert>
    );
  }

  const failedCampaigns = [...sources.values()].filter((value) => value.failed).map((value) => value.campaign.title);
  const names = new Map(campaigns.map((value) => [value.id, value]));
  const fromStart = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setLimit(PAGE_SIZE);
  };
  const openTab = (value: CatalogTab) => {
    setTab(value);
    setFilters(onTab(filters, value));
  };
  const shown = filtered.slice(0, limit);
  const filtering = activeFilters(filters);
  const tabs = CATALOG_TABS.filter((value) => value === 'all' || value === tab || groups.some((group) => tabOf(group.kind) === value));
  const collections = index.collections.length;
  // Another tab drops the exact kind, which belongs to this one
  const listOf = (value: CatalogTab) => filterGroups(groups, value, query, value === tab ? filters : { ...filters, kind: 'all' }, index.collections);
  const byTab = otherHits(query, tabs.map((value) => ({ value, label: t.kinds[value] })), tab, listOf);
  const byFilter = byTab ? null : unfilteredHits(query, filtered.length, filterGroups(groups, tab, query, NO_FILTERS, index.collections).length);
  const elsewhere = byTab ?? byFilter;
  const resetFilter = () => fromStart(setFilters)(NO_FILTERS);
  const others = elsewhere && (
    <OtherHits
      dictionary={dictionary}
      query={query}
      chosen={byTab ? t.kinds[tab] : null}
      hits={elsewhere}
      onShow={() => {
        if (!byTab) return resetFilter();
        fromStart(setTab)(byTab.value);
        setFilters({ ...filters, kind: 'all' });
      }}
      stage
      more={
        byTab && !byTab.more && filtering > 0 && (
          <Button variant="ghost" onClick={resetFilter}>
            {t.filterReset}
          </Button>
        )
      }
    />
  );
  const search = <SearchField hideLabel label={t.search} value={query} onChange={fromStart(setQuery)} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />;
  // Beside the title where there is room for it
  const tools = beside ? document.getElementById('catalog-search') : null;

  const detail = openGroup && (
    <CatalogDetail
      key={openGroup.lineageId}
      group={openGroup}
      name={groupName(openGroup, lang)}
      facts={groupFacts(openGroup, dictionary)}
      beside={beside}
      dictionary={dictionary}
      locale={lang}
      identity={identity}
      sources={sources}
      names={names}
      index={index}
      srd={srd}
      campaigns={campaigns}
      onChanged={refresh}
      changeIndex={changeIndex}
      onCollections={() => setDialog('collections')}
    />
  );
  const dialogs = (
    <>
      {dialog === 'filter' && (
        <CatalogFilter
          dictionary={dictionary}
          filters={filters}
          onChange={fromStart(setFilters)}
          kinds={kindsOn(groups, tab)}
          campaigns={campaigns}
          languages={languages.map((value) => ({ value, label: (dictionary.contentWizard.languages as Record<string, string>)[value] ?? value }))}
          collections={index.collections}
          count={filtered.length}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'collections' && <CollectionManager dictionary={dictionary} index={index} changeIndex={changeIndex} onClose={() => setDialog(null)} />}
    </>
  );
  if (detail && !beside)
    return (
      <>
        {detail}
        {dialogs}
      </>
    );

  return (
    <div className="space-y-5">
      {checking && <LoadingNote>{t.syncing}</LoadingNote>}
      {failedCampaigns.length > 0 && (
        <Alert tone="warning" title={t.campaignsFailedTitle}>
          {formatMessage(failedCampaigns.length === 1 ? t.campaignsFailed.one : t.campaignsFailed.several, { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(failedCampaigns.map((name) => formatMessage(t.reuse.quoted, { name }))) })}
        </Alert>
      )}

      {groups.length === 0 ? (
        <EmptyArt size="stage" art="empty-wiki" title={campaigns.length === 0 ? t.noCampaignsTitle : t.emptyTitle}>
          {campaigns.length === 0 ? t.noCampaigns : t.empty}
        </EmptyArt>
      ) : (
        <>
          <SegmentedControl<CatalogTab> className="realm-segmented--filter" label={t.kindFilter} value={tab} onChange={fromStart(openTab)} options={tabs.map((value) => ({ value, label: t.kinds[value] }))} />
          {tools ? createPortal(search, tools) : search}
          <div className="realm-catalog">
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-x-4">
                <p className="text-xs text-fg-secondary" aria-live="polite">
                  {formatMessage(t.count, { shown: shown.length, total: filtered.length })}
                </p>
                <Button variant="ghost" icon="filter" aria-haspopup="dialog" onClick={() => setDialog('filter')}>
                  {filtering > 0 ? formatMessage(t.filterActive, { count: filtering }) : t.filter}
                </Button>
              </div>

              {filtered.length === 0 ? (
                others || (
                  <EmptyArt
                    size="stage"
                    title={t.noMatchesTitle}
                    more={
                      filtering > 0 && (
                        <Button variant="ghost" onClick={resetFilter}>
                          {t.filterReset}
                        </Button>
                      )
                    }
                  >
                    {t.noMatches}
                  </EmptyArt>
                )
              ) : (
                <ul className="realm-surface realm-list-rule realm-catalog__list">
                  {shown.map((group) => (
                    <li key={group.lineageId}>
                      <button type="button" className="realm-catalog__row" aria-current={beside && group === openGroup ? 'true' : undefined} onClick={() => {
                          leavePage();
                          setOpen(group.lineageId);
                        }}
                        ref={(row) => {
                          if (!row || focusBack.current !== group.lineageId) return;
                          focusBack.current = null;
                          row.focus({ preventScroll: true });
                        }}
                      >
                        <CatalogPicture group={group} />
                        <span className="min-w-0 flex-1">
                          <span className={`realm-catalog__name${beside && group === openGroup ? ' realm-chosen' : ''}`}>{groupName(group, lang)}</span>
                          <span className="block text-xs text-fg-secondary">{groupFacts(group, dictionary)}</span>
                          {group.differs && <span className="block text-xs font-bold text-gold">{t.differsTag}</span>}
                          {group.members.every((member) => member.readonly) && <span className="block text-xs font-bold text-gold">{t.readonlyTag}</span>}
                        </span>
                        <Icon name="chevron-right" className="realm-catalog__go" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {filtered.length > shown.length && (
                <Button variant="ghost" className="w-full" onClick={() => setLimit(limit + PAGE_SIZE)}>
                  {t.showMore}
                </Button>
              )}
              {filtered.length > 0 && others}

              <button type="button" className="realm-surface realm-catalog__more" aria-haspopup="dialog" onClick={() => setDialog('collections')}>
                <Icon name="folder" className="shrink-0 text-xl text-fg-secondary" />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-fg">{t.collections.heading}</span>
                  <span className="block text-xs text-fg-secondary">
                    {formatMessage(collections === 0 ? t.collections.count.none : collections === 1 ? t.collections.count.one : t.collections.count.several, { count: collections })}
                  </span>
                </span>
                <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
              </button>
            </div>
            {beside && <div className="min-w-0">{detail}</div>}
          </div>
        </>
      )}

      {dialogs}
    </div>
  );
}

function Catalog(props: CatalogProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <CatalogView lang={props.lang} campaigns={props.campaigns} srd={props.srd} identity={identity} />}
    </IdentityGate>
  );
}

export default withSrdNames(Catalog);
