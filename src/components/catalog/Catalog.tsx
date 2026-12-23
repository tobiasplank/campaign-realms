/**
 * Personal catalog (plan section 7.6, phase 11b): the caller's content
 * across campaigns, grouped by lineage, with filters, collections and a
 * side-by-side view of the versions.
 *
 * The stored index is shown first; the sync then decrypts only rows that
 * changed and stores the index again when anything differs.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { withSrdNames } from '../base/withRules';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import SearchField from '../base/SearchField';
import Toggle from '../base/Toggle';
import IdentityGate from '../identity/IdentityGate';
import { searchable } from '../content/workspace';
import DetailDrawer from '../base/DetailDrawer';
import CollectionManager from './CollectionManager';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/content';
import '../../i18n/parts/identity';
import '../../i18n/parts/library';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { localize } from '../../lib/srd/content';
import type { Identity } from '../../lib/crypto/identity';
import { LIBRARY_KINDS, type SrdIndexEntry } from '../../lib/campaignContent/resolve';
import { groupCatalog, type CatalogGroup, type CatalogIndex, type CatalogKind } from '../../lib/catalog/model';
import { loadStoredIndex, saveIndex, syncCatalog, type CampaignSource, type CatalogCampaign } from '../../lib/catalog/sync';

// Loaded when they are shown (fix plan S8)
const CatalogDetail = later(() => import('./CatalogDetail'), { spinner: true });

const PAGE_SIZE = 50;
const CATALOG_KINDS: readonly CatalogKind[] = [...LIBRARY_KINDS, 'note'];

type SourceFilter = 'all' | 'srd' | 'own';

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
  const [saveFailed, setSaveFailed] = useState(false);
  const indexRef = useRef<CatalogIndex | null>(null);
  const revisionRef = useRef(0);
  // Saves run one after another, so each one builds on the previous revision
  const saving = useRef<Promise<void>>(Promise.resolve());

  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<CatalogKind | null>(null);
  const [campaign, setCampaign] = useState('all');
  const [source, setSource] = useState<SourceFilter>('all');
  const [language, setLanguage] = useState('all');
  const [collection, setCollection] = useState('all');
  const [differsOnly, setDiffersOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [open, setOpen] = useState<string | null>(null);

  const persist = useCallback(
    (value: CatalogIndex) => {
      saving.current = saving.current.then(async () => {
        try {
          const stored = await saveIndex(value, identity, revisionRef.current);
          revisionRef.current = stored.revision;
          setSaveFailed(false);
        } catch (err) {
          console.error('[catalog] Saving the index failed:', err);
          setSaveFailed(true);
        }
      });
    },
    [identity],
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
      .sort((a, b) => groupName(a, lang).localeCompare(groupName(b, lang), lang));
  }, [srd, index, lang]);

  const languages = useMemo(() => [...new Set(groups.flatMap((group) => group.members.flatMap((member) => Object.keys(member.name).filter((key) => member.name[key]))))].sort(), [groups]);

  const filtered = useMemo(() => {
    const needle = searchable(query.trim());
    const chosen = index?.collections.find((candidate) => candidate.id === collection);
    return groups.filter((group) => {
      if (kind && group.kind !== kind) return false;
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
  }, [groups, index, query, kind, campaign, source, language, differsOnly, collection]);

  if (status === 'loading') {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }
  if (status === 'failed' || !index) {
    return (
      <div className="space-y-3">
        <Alert tone="danger">{t.loadFailed}</Alert>
        <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={() => void load()}>
          {t.retry}
        </Button>
      </div>
    );
  }

  const failedCampaigns = [...sources.values()].filter((value) => value.failed).length;
  const counts = new Map<CatalogKind, number>();
  for (const group of groups) counts.set(group.kind, (counts.get(group.kind) ?? 0) + 1);
  const campaignTitles = new Map(campaigns.map((value) => [value.id, value.title]));
  const resetPage = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setLimit(PAGE_SIZE);
  };
  const shown = filtered.slice(0, limit);
  const openGroup = open ? filtered.find((group) => group.lineageId === open) : undefined;

  return (
    <div className="space-y-5">
      {status === 'syncing' && (
        <p className="flex items-center gap-2 text-xs text-fg-muted" role="status">
          <Icon name="loader" className="animate-spin text-accent" />
          {t.syncing}
        </p>
      )}
      {failedCampaigns > 0 && <Alert tone="warning">{formatMessage(t.campaignsFailed, { count: failedCampaigns })}</Alert>}
      {saveFailed && <Alert tone="danger">{t.indexSaveFailed}</Alert>}
      {campaigns.length === 0 && <Alert tone="info">{t.noCampaigns}</Alert>}

      <CollectionManager dictionary={dictionary} index={index} changeIndex={changeIndex} />

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <SearchField label={t.search} value={query} onChange={resetPage(setQuery)} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />
        <SegmentedControl<SourceFilter>
          label={t.sourceFilter}
          value={source}
          onChange={resetPage(setSource)}
          options={(['all', 'srd', 'own'] as const).map((value) => ({ value, label: t.sources[value] }))}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label={t.campaignFilter}
          value={campaign}
          onChange={resetPage(setCampaign)}
          options={[{ value: 'all', label: t.allCampaigns }, ...campaigns.map((value) => ({ value: value.id, label: value.title }))]}
        />
        <SelectField
          label={t.languageFilter}
          value={language}
          onChange={resetPage(setLanguage)}
          options={[{ value: 'all', label: t.allLanguages }, ...languages.map((value) => ({ value, label: (dictionary.contentWizard.languages as Record<string, string>)[value] ?? value }))]}
        />
        <SelectField
          label={t.collectionFilter}
          value={collection}
          onChange={resetPage(setCollection)}
          options={[{ value: 'all', label: t.allCollections }, ...index.collections.map((value) => ({ value: value.id, label: value.name }))]}
        />
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t.kindFilter}>
        {[null, ...CATALOG_KINDS.filter((value) => counts.has(value))].map((value) => (
          <Button key={value ?? 'all'} type="button" size="sm" variant={kind === value ? 'primary' : 'secondary'} aria-pressed={kind === value} onClick={() => resetPage(setKind)(value)}>
            {value ? `${value === 'note' ? t.note : dictionary.contentManager.kinds[value]} (${counts.get(value) ?? 0})` : t.allKinds}
          </Button>
        ))}
      </div>

      <Toggle checked={differsOnly} onChange={resetPage(setDiffersOnly)} label={t.differsOnly} size="sm" />

      <p className="text-2xs text-fg-muted" aria-live="polite">
        {formatMessage(t.count, { shown: shown.length, total: filtered.length })}
      </p>

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-line-subtle realm-surface px-4 py-6 text-center text-sm text-fg-muted">{groups.length === 0 ? t.empty : t.noMatches}</p>
      ) : (
        <ul className="divide-y divide-line-subtle overflow-hidden rounded-xl border border-line realm-surface">
          {shown.map((group) => {
            const expanded = open === group.lineageId;
            const campaignCount = new Set(group.members.map((member) => member.campaignId)).size;
            const versionCount = new Set(group.members.map((member) => member.hash)).size;
            return (
              <li key={group.lineageId}>
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-surface-hover"
                  aria-haspopup="dialog"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : group.lineageId)}
                >
                  <span className="min-w-0 flex-1 font-medium text-fg">{groupName(group, lang)}</span>
                  <span className="flex flex-wrap gap-1.5">
                    <Tag>{kindLabel(group.kind, dictionary)}</Tag>
                    {group.srd && <Tag variant="gold">{t.srdTag}</Tag>}
                    <Tag variant="neutral">{formatMessage(t.campaignsTag, { count: campaignCount })}</Tag>
                    {versionCount > 1 && <Tag variant="neutral">{formatMessage(t.versionsTag, { count: versionCount })}</Tag>}
                    {group.differs && <Tag variant="warning">{t.differsTag}</Tag>}
                    {group.members.every((member) => member.readonly) && <Tag variant="neutral">{t.readonlyTag}</Tag>}
                  </span>
                  <Icon name="chevron-right" className="text-fg-muted" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* The open entry sits in the detail drawer, so the list keeps its place ([UI-2]) */}
      <DetailDrawer open={openGroup !== undefined} title={openGroup ? groupName(openGroup, lang) : ''} subtitle={openGroup ? kindLabel(openGroup.kind, dictionary) : undefined} onClose={() => setOpen(null)} closeLabel={dictionary.ui.close}>
        {openGroup && (
          <CatalogDetail
            group={openGroup}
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
        )}
      </DetailDrawer>

      {filtered.length > shown.length && (
        <Button variant="secondary" size="sm" onClick={() => setLimit(limit + PAGE_SIZE)}>
          {t.showMore}
        </Button>
      )}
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
