/**
 * Personal catalog (plan section 7.6, phase 11b): the caller's content
 * across campaigns, grouped by lineage, with filters, collections and a
 * side-by-side view of the versions. Look: plan
 * 20261230_plan_redesign_foundation.md, stage 10.
 *
 * The stored index is shown first; the sync then decrypts only rows that
 * changed and stores the index again when anything differs.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { withSrdNames } from '../base/withRules';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import EmptyArt from '../base/EmptyArt';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import { PlaceholderRows } from '../base/Placeholder';
import SearchField from '../base/SearchField';
import IdentityGate from '../identity/IdentityGate';
import { LIBRARY_BESIDE, LIBRARY_GROUP_IDS, LIBRARY_GROUPS, LIBRARY_PAGE } from '../content/libraryGroups';
import LibraryPicture from '../content/LibraryPicture';
import { searchable } from '../content/workspace';
import { NO_FILTERS, type CatalogFilterValues } from './filters';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/content';
import '../../i18n/parts/identity';
import '../../i18n/parts/library';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { localize } from '../../lib/srd/content';
import type { Identity } from '../../lib/crypto/identity';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { compareLabels } from '../../lib/ui/collate';
import { useWide } from '../../lib/ui/useWide';
import { LIBRARY_KINDS, srdKey, type SrdIndexEntry } from '../../lib/campaignContent/resolve';
import { groupCatalog, type CatalogGroup, type CatalogIndex, type CatalogKind } from '../../lib/catalog/model';
import { loadStoredIndex, saveIndex, syncCatalog, type CampaignSource, type CatalogCampaign } from '../../lib/catalog/sync';
import '../../styles/library.css';

// Loaded when they are shown (fix plan S8)
const CatalogDetail = later(() => import('./CatalogDetail'), { spinner: true });

const CatalogFilters = later(() => import('./CatalogFilters'));
const CollectionManager = later(() => import('./CollectionManager'));

const CATALOG_KINDS: readonly CatalogKind[] = [...LIBRARY_KINDS, 'note'];

const AREAS = [...LIBRARY_GROUP_IDS, 'notes'] as const;
type Area = (typeof AREAS)[number];

interface CatalogProps {
  lang: Locale;
  userId: string;
  campaigns: CatalogCampaign[];
  srd: SrdIndexEntry[];
}

type Status = 'loading' | 'failed' | 'syncing' | 'ready';

export const kindLabel = (kind: CatalogKind, dictionary: TranslationDictionary) =>
  kind === 'note' ? dictionary.catalog.noteTag : dictionary.contentManager.kindTags[kind];

/** Display name of a group: its first version's name, else the SRD name */
export const groupName = (group: CatalogGroup, locale: string) => localize(group.members[0]?.name ?? group.srd?.name ?? {}, locale);

function CatalogView({ lang, campaigns, srd, identity }: Omit<CatalogProps, 'userId'> & { identity: Identity }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.catalog;
  const [status, setStatus] = useState<Status>('loading');
  const [index, setIndex] = useState<CatalogIndex | null>(null);
  const [sources, setSources] = useState<Map<string, CampaignSource>>(new Map());
  /** What the server said when the collections could not be stored */
  const [saveFailed, setSaveFailed] = useState<string | null>(null);
  const indexRef = useRef<CatalogIndex | null>(null);
  const revisionRef = useRef(0);
  // Saves run one after another, so each one builds on the previous revision
  const saving = useRef<Promise<void>>(Promise.resolve());

  const [query, setQuery] = useState('');
  const [area, setArea] = useState<Area>('all');
  const [filters, setFilters] = useState<CatalogFilterValues>(NO_FILTERS);
  const [limit, setLimit] = useState(LIBRARY_PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [window, setWindow] = useState<'filters' | 'collections' | null>(null);
  const wide = useWide(LIBRARY_BESIDE);

  const persist = useCallback(
    (value: CatalogIndex) => {
      saving.current = saving.current.then(async () => {
        try {
          const stored = await saveIndex(value, identity, revisionRef.current);
          revisionRef.current = stored.revision;
          setSaveFailed(null);
        } catch (err) {
          console.error('[catalog] Saving the index failed:', err);
          setSaveFailed(err instanceof ContentRequestError && err.message ? err.message : t.changesKept);
        }
      });
    },
    [identity, t],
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

  const inArea = useMemo(() => {
    if (area === 'notes') return groups.filter((group) => group.kind === 'note');
    const kinds: readonly CatalogKind[] = LIBRARY_GROUPS[area].kinds;
    return area === 'all' ? groups : groups.filter((group) => kinds.includes(group.kind));
  }, [groups, area]);
  const kindsHere = useMemo(() => CATALOG_KINDS.filter((kind) => inArea.some((group) => group.kind === kind)), [inArea]);

  const filtered = useMemo(() => {
    const needle = searchable(query.trim());
    const { kind, campaign, source, language, differsOnly, collection } = filters;
    const chosen = index?.collections.find((candidate) => candidate.id === collection);
    return inArea.filter((group) => {
      // A kind chosen in another area filters nothing here
      if (kind !== 'all' && kindsHere.includes(kind) && group.kind !== kind) return false;
      if (campaign !== 'all' && !group.members.some((member) => member.campaignId === campaign)) return false;
      if (source === 'srd' && !group.srd) return false;
      if (source === 'own' && group.srd) return false;
      if (language !== 'all' && !group.members.some((member) => Boolean(member.name[language]))) return false;
      if (differsOnly && !group.differs) return false;
      if (chosen && !chosen.lineages.includes(group.lineageId)) return false;
      if (!needle) return true;
      const names = [...group.members.flatMap((member) => Object.values(member.name)), ...(group.srd ? Object.values(group.srd.name) : [])];
      return names.some((name) => searchable(name).includes(needle));
    });
  }, [inArea, kindsHere, index, query, filters]);

  if (status === 'loading') {
    return (
      <div role="status">
        <span className="sr-only">{t.loading}</span>
        <PlaceholderRows count={8} className="h-14" />
      </div>
    );
  }
  if (status === 'failed' || !index) {
    return (
      <Alert
        tone="danger"
        action={
          <Button size="sm" onClick={() => void load()}>
            {t.retry}
          </Button>
        }
      >
        {t.loadFailed}
      </Alert>
    );
  }

  const failedCampaigns = [...sources.values()].filter((value) => value.failed).map((value) => value.campaign.title);
  const campaignTitles = new Map(campaigns.map((value) => [value.id, value.title]));
  /** Every change of what is listed starts at the first page again */
  const list = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setLimit(LIBRARY_PAGE);
  };
  const reset = list(() => {
    setQuery('');
    setArea('all');
    setFilters(NO_FILTERS);
  });
  const shown = filtered.slice(0, limit);
  // Beside the list there is always something open; the drawer opens only when asked
  const openGroup = (open === null ? undefined : filtered.find((group) => group.lineageId === open)) ?? (wide ? shown.at(0) : undefined);

  const facts = (group: CatalogGroup) => {
    const count = new Set(group.members.map((member) => member.campaignId)).size;
    return [kindLabel(group.kind, dictionary), group.srd ? t.srdTag : t.ownTag, count === 1 ? t.inCampaigns.one : formatMessage(t.inCampaigns.many, { count })].join(', ');
  };
  const detail = (group: CatalogGroup) => {
    const states = [group.differs && t.differsTag, group.members.every((member) => member.readonly) && t.readonlyTag].filter((word) => word !== false);
    return (
      <>
        {facts(group)}
        {states.length > 0 && <strong className="block text-gold">{states.join(', ')}</strong>}
      </>
    );
  };
  const picture = (group: CatalogGroup, className?: string) =>
    group.kind === 'note' ? (
      <span className={`realm-library__picture realm-picture-rows__picture ${className ?? ''}`} aria-hidden="true">
        <Icon name="scroll-text" />
      </span>
    ) : (
      <LibraryPicture entry={{ kind: group.kind, srdKey: group.srd ? srdKey(group.srd.kind, group.srd.slug) : undefined, facts: group.srd?.facts ?? {} }} className={className} />
    );
  const openParts = openGroup && (
    <CatalogDetail
      key={openGroup.lineageId}
      group={openGroup}
      name={groupName(openGroup, lang)}
      dictionary={dictionary}
      locale={lang}
      identity={identity}
      sources={sources}
      campaignTitles={campaignTitles}
      index={index}
      srd={srd}
      campaigns={campaigns}
      onChanged={refresh}
      changeIndex={changeIndex}
    />
  );
  const narrowed = (Object.keys(NO_FILTERS) as (keyof CatalogFilterValues)[]).filter((key) => filters[key] !== NO_FILTERS[key]).length;

  return (
    <div className="space-y-5">
      {groups.length > 0 && (
        <>
          <div className="realm-library-mine__search">
            <SearchField label={t.search} hideLabel value={query} onChange={list(setQuery)} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />
          </div>
          <div className="realm-library__groups" role="group" aria-label={dictionary.contentManager.groupsLabel}>
            {AREAS.map((id) => (
              <button key={id} type="button" aria-pressed={area === id} onClick={() => list(setArea)(id)}>
                <Icon name={id === 'notes' ? 'scroll-text' : LIBRARY_GROUPS[id].icon} />
                <span className={area === id ? 'realm-chosen' : undefined}>{id === 'notes' ? t.note : dictionary.contentManager.groups[id]}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {failedCampaigns.length > 0 && <Alert tone="warning">{formatMessage(t.campaignsFailed, { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(failedCampaigns) })}</Alert>}
      {saveFailed !== null && (
        <Alert
          tone="danger"
          action={
            <Button size="sm" onClick={() => indexRef.current && persist(indexRef.current)}>
              {t.retry}
            </Button>
          }
        >
          <strong className="block">{t.indexSaveFailed}</strong>
          {saveFailed}
        </Alert>
      )}

      {groups.length === 0 ? (
        status === 'syncing' ? (
          <div role="status">
            <span className="sr-only">{t.syncing}</span>
            <PlaceholderRows count={8} className="h-14" />
          </div>
        ) : (
          <EmptyArt size="stage" title={t.emptyTitle}>
            {campaigns.length === 0 ? t.noCampaigns : t.empty}
          </EmptyArt>
        )
      ) : (
        <div className="realm-library-mine">
          <div className="realm-library__list">
            <div className="realm-library__bar">
              <p className="text-2xs text-fg-secondary" role="status">
                {status === 'syncing' ? t.syncing : formatMessage(t.count, { shown: shown.length, total: filtered.length })}
              </p>
              <Button size="sm" aria-haspopup="dialog" onClick={() => setWindow('filters')}>
                {narrowed > 0 ? formatMessage(t.filtered, { count: narrowed }) : dictionary.contentManager.filterTitle}
              </Button>
            </div>
            {filtered.length === 0 ? (
              <EmptyArt size="stage" title={dictionary.contentManager.emptyTitle} more={<Button onClick={() => reset(undefined)}>{dictionary.contentManager.resetFilters}</Button>}>
                {t.noMatches}
              </EmptyArt>
            ) : (
              <ul className="realm-surface realm-list-rule realm-picture-rows">
                {shown.map((group) => (
                  <PictureRow
                    key={group.lineageId}
                    picture={picture(group)}
                    name={groupName(group, lang)}
                    detail={detail(group)}
                    current={wide && group === openGroup}
                    onOpen={() => setOpen(group.lineageId)}
                    end={<Icon name="chevron-right" className="text-fg-muted" />}
                  />
                ))}
              </ul>
            )}
            {filtered.length > shown.length && <Button onClick={() => setLimit(limit + LIBRARY_PAGE)}>{t.showMore}</Button>}
            <button type="button" className="realm-library-more realm-surface" aria-haspopup="dialog" onClick={() => setWindow('collections')}>
              <Icon name="folder" />
              <span className="min-w-0 flex-1">
                <strong className="block text-xs">{t.collections.heading}</strong>
                <span className="block text-2xs text-fg-secondary">{index.collections.length === 0 ? t.collections.empty : index.collections.map((value) => value.name).join(', ')}</span>
              </span>
              <Icon name="chevron-right" />
            </button>
          </div>
          {wide && openGroup && (
            <section className="realm-library__open" aria-labelledby="catalog-open">
              <header className="realm-library__head">
                {picture(openGroup, 'realm-library__picture--open')}
                <div className="min-w-0">
                  <h2 id="catalog-open">{groupName(openGroup, lang)}</h2>
                  <p className="text-xs text-fg-secondary">{detail(openGroup)}</p>
                </div>
              </header>
              {openParts}
            </section>
          )}
        </div>
      )}

      {/* Without room beside the list the open entry sits in the drawer, so the list keeps its place ([UI-2]) */}
      {!wide && (
        <DetailDrawer
          open={openGroup !== undefined}
          title={openGroup ? groupName(openGroup, lang) : ''}
          note={openGroup && <p className="text-xs text-fg-secondary">{detail(openGroup)}</p>}
          picture={openGroup && picture(openGroup)}
          onClose={() => setOpen(null)}
          closeLabel={dictionary.ui.close}
        >
          {openParts}
        </DetailDrawer>
      )}
      {window === 'filters' && (
        <CatalogFilters
          dictionary={dictionary}
          values={filters}
          onChange={list(setFilters)}
          kinds={kindsHere}
          campaigns={campaigns}
          languages={languages}
          collections={index.collections}
          count={filtered.length}
          onReset={() => reset(undefined)}
          onClose={() => setWindow(null)}
        />
      )}
      {window === 'collections' && <CollectionManager dictionary={dictionary} index={index} changeIndex={changeIndex} onClose={() => setWindow(null)} />}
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
