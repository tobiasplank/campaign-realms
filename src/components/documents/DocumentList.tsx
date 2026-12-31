/**
 * The documents of a campaign (plan 20261221_plan_next_stage/07, phase 2;
 * redesign, stage 8). Wide windows show folders, papers and the chosen paper
 * beside each other; narrow ones first the folders with the papers that lie
 * in none, then one folder, and a paper opens in front of the page. Players
 * have no folders: theirs are the papers they hold.
 */
import { useEffect, useState } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import ConfirmBar from '../base/ConfirmBar';
import Icon, { type IconName } from '../base/Icon';
import OtherHits from '../base/OtherHits';
import SearchField from '../base/SearchField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import Tag from '../base/Tag';
import { ActionLine } from './DocumentActions';
import { KindThumb, LyingDocument, PaperThumb } from './DocumentPaper';
import type { DocumentNames } from './DocumentPassages';
import { StillDocument } from './StillPaper';
import type { PaperActions, PaperEnding } from './useHandover';
import { useRoomy } from './useRoomy';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/documents';
import { isWhole, type OpenDocument } from '../../lib/documents';
import type { DocumentKind } from '../../lib/documents/document';
import { BUILT_IN_IDS, BUILT_IN_TEMPLATES, builtInDraft, type DocumentDraft } from '../../lib/documents/draft';
import { npcHolder } from '../../lib/documents/place';
import { compareLabels } from '../../lib/ui/collate';
import { formatMessage } from '../../lib/ui/format';
import { otherHits } from '../../lib/ui/otherHits';
import { isObject } from '../../lib/validate';

interface DocumentListProps {
  documents: readonly OpenDocument[];
  dictionary: TranslationDictionary;
  lang: string;
  isDm: boolean;
  userId: string;
  /** Null when the members could not be loaded: then nobody's papers are sorted by who wrote them */
  dmIds: readonly string[] | null;
  folders: readonly string[];
  names: DocumentNames;
  /** What a mention is called, for the beginnings of small papers */
  nameOf: (ref: string) => string;
  query: string;
  onQuery: (query: string) => void;
  matches: (document: OpenDocument) => boolean;
  /** "With Mira"; null while nobody holds it */
  heldBy: (document: OpenDocument) => string | null;
  personName: (userId: string) => string;
  actionsOf: (document: OpenDocument) => PaperActions;
  /** What a member did with it last; null when a Dungeon Master handed it out */
  stepText: (document: OpenDocument) => string | null;
  /** Players: not read yet. DM roles: a player gave it to an NPC and it was not opened on this device */
  isNew: (document: OpenDocument) => boolean;
  busy: boolean;
  /** The paper chosen beside the list */
  beside: string | null;
  onBeside: (id: string) => void;
  onOpen: (id: string) => void;
  onNewFolder: () => void;
  onBuiltIn: (draft: DocumentDraft) => void;
}

/** `f:<name>` for a folder of the campaign */
type Place = 'all' | 'loose' | 'players' | 'npcs' | 'templates' | `f:${string}`;
type Filter = 'all' | 'unread' | 'own' | 'given' | 'kept';

/** A folder opened on a phone is a page to come back from; its name stands nowhere but here */
const insideFolder = (): boolean => {
  const state: unknown = window.history.state;
  return isObject(state) && state.documentFolder === true;
};

const TABS = 'documents-filter';

export default function DocumentList(props: DocumentListProps) {
  const { documents, dictionary, isDm, dmIds, folders, matches, lang, isNew, query } = props;
  const t = dictionary.documents;
  const roomy = useRoomy();
  const [chosen, setPlace] = useState<Place | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  // Its last document may have left the folder
  const known = chosen?.startsWith('f:') && !folders.includes(chosen.slice(2)) ? null : chosen;
  const searching = query.trim() !== '' || filter !== 'all';
  /** Narrow windows start with the folders */
  const root = isDm && !roomy && !known && !searching;
  const place: Place = known ?? (root ? 'loose' : 'all');

  useEffect(() => {
    const back = () => {
      if (!insideFolder()) setPlace(null);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const enter = (next: Place) => {
    if (!roomy) {
      const state: unknown = window.history.state;
      window.history.pushState({ ...(isObject(state) ? state : {}), documentFolder: true }, '');
      window.scrollTo({ top: 0 });
    }
    setPlace(next);
  };
  const leave = () => {
    if (insideFolder()) window.history.back();
    else setPlace(null);
  };

  const templates = documents.filter((document) => document.secret?.payload.template);
  const papers = documents.filter((document) => !document.secret?.payload.template);
  const byPlayer = (document: OpenDocument) => isDm && dmIds !== null && document.record.creatorId !== null && !dmIds.includes(document.record.creatorId);
  const inPlace = (where: Place): readonly OpenDocument[] => {
    if (where === 'all') return papers;
    if (where === 'templates') return templates;
    if (where === 'players') return papers.filter(byPlayer);
    if (where === 'npcs') return papers.filter((document) => npcHolder(document) !== null);
    if (where === 'loose') return papers.filter((document) => !document.secret?.payload.folder && !byPlayer(document));
    return papers.filter((document) => document.secret?.payload.folder === where.slice(2));
  };
  const places: { id: Place; label: string; icon: IconName; count: number }[] = [
    { id: 'all' as const, label: t.allDocuments, icon: 'mail' as const, count: papers.length },
    ...folders.map((name) => ({ id: `f:${name}` as const, label: name, icon: 'folder' as const, count: inPlace(`f:${name}`).length })),
    ...(dmIds ? [{ id: 'players' as const, label: t.byPlayers, icon: 'user' as const, count: inPlace('players').length }] : []),
    { id: 'npcs' as const, label: t.atNpcs, icon: 'users' as const, count: inPlace('npcs').length },
    { id: 'templates' as const, label: t.templates, icon: 'copy' as const, count: templates.length + BUILT_IN_IDS.length },
  ].filter(({ id, count }) => count > 0 || (id !== 'npcs' && id !== 'players'));

  const passes = (document: OpenDocument, wanted: Filter): boolean => {
    if (wanted === 'all') return true;
    if (wanted === 'unread') return isNew(document);
    if (wanted === 'own') return document.record.creatorId === props.userId;
    return (document.record.visibility === 'selected') === (wanted === 'given');
  };
  const listOf = (where: Place, wanted: Filter) => inPlace(where).filter((document) => matches(document) && passes(document, where === 'templates' ? 'all' : wanted));
  const shown = listOf(place, filter)
    // What is new lies on top
    .sort((a, b) => Number(isNew(b)) - Number(isNew(a)));
  const builtIn =
    place === 'templates'
      ? BUILT_IN_IDS.map((id) => ({ id, name: t.builtIn[id].name, kind: BUILT_IN_TEMPLATES[id].kind as DocumentKind }))
          .filter((entry) => `${entry.name} ${t.kinds[entry.kind]}`.toLowerCase().includes(query.trim().toLowerCase()))
          .sort((a, b) => compareLabels(a.name, b.name, lang))
      : [];
  // The first one lies there without having been read
  const beside = roomy ? (shown.find((document) => document.id === props.beside) ?? shown[0] ?? null) : null;
  const filters: readonly Filter[] = isDm ? ['all', 'unread', 'own', 'given', 'kept'] : ['all', 'unread', 'own'];
  const label = places.find(({ id }) => id === place)?.label ?? t.loose;
  // Left out by the filter; otherwise by the folder. Templates are looked for among themselves
  const byFilter = place === 'templates' ? null : otherHits(query, filters.map((value) => ({ value, label: t.filters[value] })), filter, (wanted) => listOf(place, wanted));
  const byFolder = place === 'templates' || byFilter ? null : otherHits<Place>(query, [{ value: 'all', label: t.allFolders }], place, (where) => listOf(where, 'all'));
  const elsewhere = byFilter ?? byFolder;
  const others = elsewhere && (
    <OtherHits
      dictionary={dictionary}
      query={query}
      chosen={byFilter ? t.filters[filter] : label}
      hits={elsewhere}
      onShow={() => {
        if (byFilter) setFilter(byFilter.value);
        else setPlace('all');
      }}
      onReset={() => {
        props.onQuery('');
        setFilter('all');
      }}
      stage
    />
  );
  /** Players on phones see the newest ones lying there, as on a table */
  const lying = !isDm && !roomy && !searching ? shown.slice(0, 3) : [];

  const folderRows = (entries: typeof places) => (
    <nav aria-label={t.folders}>
      <ul className="realm-surface realm-list-rule">
        {entries.map(({ id, label: name, icon, count }) => {
          const current = !root && id === place;
          return (
            <li key={id}>
              <button type="button" className="realm-docs-folder" aria-current={current || undefined} onClick={() => enter(id)}>
                <Icon name={icon} />
                <span className="min-w-0 flex-1">
                  <span className={current ? 'realm-chosen inline-block pb-2 wrap-anywhere font-semibold' : 'wrap-anywhere'}>{name}</span>
                </span>
                <span className="text-xs text-fg-secondary">{count}</span>
                {!roomy && <Icon name="chevron-right" />}
              </button>
            </li>
          );
        })}
        <li>
          <button type="button" className="realm-docs-folder" onClick={props.onNewFolder}>
            <Icon name="plus" />
            {t.newFolder}
          </button>
        </li>
      </ul>
    </nav>
  );

  const list = (
    <>
      {root && folderRows(places.filter(({ id }) => id !== 'all'))}
      {!roomy && known && (
        <div className="flex min-h-11 items-center gap-2">
          <Button variant="ghost" icon="arrow-left" aria-label={t.folders} title={t.folders} className="-ml-3" onClick={leave} />
          <h2 className="realm-docs-heading min-w-0 wrap-anywhere">{label}</h2>
        </div>
      )}
      {lying.length > 0 && (
        <div className="realm-docs-lying">
          {lying.map((document) => (
            <LyingDocument key={document.id} document={document} nameOf={props.nameOf} isNew={isNew(document)} dictionary={dictionary} onOpen={() => props.onOpen(document.id)} />
          ))}
        </div>
      )}
      {root && shown.length > 0 && <h2 className="realm-docs-heading">{t.loose}</h2>}
      {shown.length + builtIn.length === 0 &&
        !root &&
        (others ?? (
          <p className="text-sm text-fg-secondary" role="status">
            {t.noMatches}
          </p>
        ))}
      {shown.length + builtIn.length > 0 && (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {shown.map((document) => (
            <Row key={document.id} document={document} {...props} current={document.id === beside?.id} roomy={roomy} byPlayer={byPlayer(document)} />
          ))}
          {builtIn.map((entry) => (
            <li key={entry.id}>
              <span className="realm-picture-rows__link">
                <KindThumb look={{ kind: entry.kind, cover: '' }} />
                <span className="min-w-0 flex-1">
                  <span className="realm-picture-rows__name realm-docs-name">{entry.name}</span>
                  <span className="realm-picture-rows__detail">{t.kinds[entry.kind]}</span>
                </span>
              </span>
              <Button variant="ghost" size="sm" aria-label={`${t.actions.useTemplate}: ${entry.name}`} onClick={() => props.onBuiltIn(builtInDraft(entry.id, t.builtIn[entry.id]))}>
                {t.actions.useTemplate}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {shown.length > 0 && others}
    </>
  );

  return (
    <div className="realm-docs-desk" data-folders={isDm || undefined}>
      {roomy && isDm && folderRows(places)}
      <div className="min-w-0 space-y-3">
        <SearchField label={isDm ? t.searchAll : t.search} hideLabel placeholder={isDm ? t.searchAll : t.search} value={query} onChange={props.onQuery} clearLabel={t.clearSearch} />
        {place !== 'templates' && <Tabs idPrefix={TABS} label={t.filterLabel} value={filter} onChange={setFilter} tabs={filters.map((id) => ({ id, label: t.filters[id] }))} />}
        {place === 'templates' ? (
          <div className="space-y-4">{list}</div>
        ) : (
          <div {...tabPanelProps(TABS, filter, true)} className="space-y-4">
            {list}
          </div>
        )}
      </div>
      {roomy && (
        <section className="realm-docs-beside" aria-label={beside ? nameOfPaper(beside, dictionary) : t.pickOne}>
          {beside ? <Beside key={beside.id} {...props} document={beside} /> : <p className="text-sm text-fg-secondary">{t.pickOne}</p>}
        </section>
      )}
    </div>
  );
}

/** The title, or what stands outside while nobody may read it */
function nameOfPaper(document: OpenDocument, dictionary: TranslationDictionary): string {
  const { inside, payload } = document;
  return inside.state === 'open' ? inside.row.payload.title : payload.cover || dictionary.documents.kinds[payload.kind];
}

function Beside({ document, dictionary, names, actionsOf, stepText, busy, onOpen }: DocumentListProps & { document: OpenDocument }) {
  const t = dictionary.documents;
  const { origin, hint, ...actions } = actionsOf(document);
  const last = stepText(document) ?? origin;
  return (
    <>
      <StillDocument document={document} names={names} dictionary={dictionary} />
      <ActionLine {...actions} name={nameOfPaper(document, dictionary)} dictionary={dictionary} busy={busy}>
        {document.inside.state === 'sealed' ? (
          <Button variant="ghost" size="sm" icon="mail" onClick={() => onOpen(document.id)}>
            {t.actions.open}
          </Button>
        ) : (
          <Button variant="ghost" size="sm" icon="maximize" aria-label={t.enlarge} title={t.enlarge} onClick={() => onOpen(document.id)} />
        )}
      </ActionLine>
      {(last || hint) && <p className="text-center text-xs text-fg-secondary">{last || hint}</p>}
    </>
  );
}

interface RowProps extends DocumentListProps {
  document: OpenDocument;
  byPlayer: boolean;
  current: boolean;
  roomy: boolean;
}

function Row({ document, dictionary, isDm, heldBy, personName, actionsOf, isNew, busy, onOpen, onBeside, byPlayer, current, roomy }: RowProps) {
  const t = dictionary.documents;
  const [asking, setAsking] = useState(false);
  const { payload, inside, seal, record } = document;
  const text = inside.state === 'open' ? inside.row.payload : null;
  const name = nameOfPaper(document, dictionary);
  const isTemplate = Boolean(document.secret?.payload.template);
  const burnt = document.place?.payload.step === 'burnt';
  const { main, share, menu, ending, origin } = actionsOf(document);
  const about = [
    t.kinds[payload.kind],
    text && text.pages.length > 1 && formatMessage(t.pages, { count: text.pages.length }),
    inside.state === 'unreadable' && t.unreadable,
    seal && payload.seal && (isWhole(seal) ? t.seal.whole : t.seal.broken),
    isDm && inside.state === 'open' && inside.fragments.length > 0 && t.state.passages,
    byPlayer && record.creatorId && formatMessage(t.state.player, { name: personName(record.creatorId) }),
    isDm && !isTemplate && (heldBy(document) ?? (burnt ? t.state.burnt : record.visibility === 'gm' ? t.state.dmOnly : t.state.nobody)),
    origin,
  ]
    .filter(Boolean)
    .join(' · ');
  const askEnding = ({ id, label, icon }: PaperEnding): ActionMenuItem => ({ id, label, icon, tone: 'danger', separated: true, onSelect: () => setAsking(true) });
  const items: ActionMenuItem[] = [
    ...(main ? [{ id: 'main', label: main.label, icon: main.icon, onSelect: main.onSelect }] : []),
    ...(share ? [{ id: 'share', label: share.label, icon: 'package' as const, onSelect: share.onSelect }] : []),
    ...menu,
    ...(ending ? [askEnding(ending)] : []),
  ];
  return (
    <li data-document={document.id} className="flex-wrap">
      <button type="button" className="realm-picture-rows__link" aria-current={current || undefined} onClick={() => (roomy ? onBeside(document.id) : onOpen(document.id))}>
        <PaperThumb document={document} />
        <span className="min-w-0 flex-1">
          <span className="realm-picture-rows__name realm-docs-name">
            <span className={current ? 'realm-chosen inline-block pb-2' : undefined}>{name}</span>
            {isNew(document) && (
              <>
                {' '}
                <Tag variant="gold">{t.isNew}</Tag>
              </>
            )}
          </span>
          <span className="realm-picture-rows__detail">{about}</span>
        </span>
      </button>
      {items.length > 0 && <ActionMenu label={formatMessage(t.actions.more, { name })} items={items} disabled={busy} />}
      {asking && ending && <ConfirmBar confirm={{ key: document.id, text: ending.question, label: ending.label, run: ending.run }} cancel={t.giveDialog.cancel} onClose={() => setAsking(false)} />}
    </li>
  );
}
