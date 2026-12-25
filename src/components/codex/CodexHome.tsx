/**
 * Codex overview: search, the list with filters, and the geography,
 * organization and relations views built from the entries' connections.
 */
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import Tag from '../base/Tag';
import Toggle from '../base/Toggle';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import { formatMessage } from '../../lib/ui/format';
import { ENCYCLOPEDIA_TYPES, GROUP_TYPES, PLACE_TYPES, WIKI_STATUSES, WIKI_TYPES } from '../../lib/wiki/entry';
import { searchWiki, wikiTree, type WikiGraph, type WikiItem, type WikiTreeNode } from '../../lib/wiki/graph';
import { useEntryMenu, type EntryActions } from './EntryMenu';
import { CODEX_VIEWS, routeQuery, statusName, typeName, type CodexLabels, type CodexRoute, type CodexView, type SecretView } from './shared';

interface CodexHomeProps {
  t: CodexLabels;
  dictionary: TranslationDictionary;
  graph: WikiGraph;
  isDm: boolean;
  view: CodexView;
  navigate: (route: CodexRoute, replace?: boolean) => void;
  secretView: SecretView;
  /** Entries with something new for the reader */
  newIds: ReadonlySet<string>;
  /** Three-dot menu of the list rows */
  actions?: EntryActions;
}

const VIEW_ICONS = { list: 'list', encyclopedia: 'book-open', geography: 'map', organization: 'network', relations: 'heart-handshake' } as const;

/** A link to an entry that opens inside the island */
export function EntryLink({ item, navigate, className }: { item: WikiItem; navigate: CodexHomeProps['navigate']; className?: string }) {
  const route: CodexRoute = { page: 'entry', code: item.code };
  return (
    <a
      href={routeQuery(route)}
      className={className ?? 'font-medium text-fg hover:text-accent'}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        navigate(route);
      }}
    >
      {item.payload.title}
    </a>
  );
}

export function Meta({ item, t }: { item: WikiItem; t: CodexLabels }) {
  const status = statusName(item.payload, t);
  return (
    <span className="text-2xs text-fg-muted">
      {typeName(item.payload, t)}
      {status && ` · ${status}`}
      {item.payload.rank && ` · ${item.payload.rank}`}
    </span>
  );
}

/** DM only and entries for some members differ from the normal case */
function VisibilityTag({ item, t }: { item: WikiItem; t: CodexLabels }) {
  if (item.visibility === 'party') return null;
  if (item.payload.audience || item.visibility === 'selected') return <Tag variant="gold">{t.limited}</Tag>;
  return <Tag variant="gold">{t.gmOnly}</Tag>;
}

/** Something changed for the reader since they last opened the entry */
function NewTag({ item, t, newIds }: { item: WikiItem; t: CodexLabels; newIds: ReadonlySet<string> }) {
  return newIds.has(item.id) ? <Tag variant="primary">{t.reads.new}</Tag> : null;
}

function EntryRow({ item, t, navigate, newIds, actions }: { item: WikiItem; t: CodexLabels; navigate: CodexHomeProps['navigate']; newIds: ReadonlySet<string>; actions?: EntryActions }) {
  const { menu, bar } = useEntryMenu(item, t, navigate, actions);
  return (
    <li className="space-y-2 rounded-lg border border-line-subtle bg-surface px-4 py-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <EntryLink item={item} navigate={navigate} className="font-serif text-base font-semibold text-heading hover:text-accent" />
            <Meta item={item} t={t} />
            <VisibilityTag item={item} t={t} />
            <NewTag item={item} t={t} newIds={newIds} />
          </div>
          {item.payload.summary && <p className="mt-1 text-sm text-fg-secondary">{item.payload.summary}</p>}
        </div>
        {menu}
      </div>
      {bar}
    </li>
  );
}

function Tree({
  nodes,
  t,
  graph,
  navigate,
  members,
  newIds,
  depth = 0,
}: {
  nodes: WikiTreeNode[];
  t: CodexLabels;
  graph: WikiGraph;
  navigate: CodexHomeProps['navigate'];
  members: boolean;
  newIds: ReadonlySet<string>;
  depth?: number;
}) {
  return (
    <ul className={depth === 0 ? 'space-y-2' : 'mt-2 space-y-2 border-l border-line-subtle pl-4'}>
      {nodes.map((node) => {
        const people = members ? (graph.members.get(node.item.id) ?? []) : [];
        return (
          <li key={node.item.id}>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <EntryLink item={node.item} navigate={navigate} />
              <Meta item={node.item} t={t} />
              <VisibilityTag item={node.item} t={t} />
              <NewTag item={node.item} t={t} newIds={newIds} />
            </div>
            {people.length > 0 && (
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-fg-secondary">
                <span className="text-fg-muted">{t.entry.members}:</span>
                {people.map((person, index) => (
                  <span key={person.id}>
                    <EntryLink item={person} navigate={navigate} className="text-fg-secondary hover:text-accent" />
                    {index < people.length - 1 && ','}
                  </span>
                ))}
              </p>
            )}
            {node.children.length > 0 && <Tree nodes={node.children} t={t} graph={graph} navigate={navigate} members={members} newIds={newIds} depth={depth + 1} />}
          </li>
        );
      })}
    </ul>
  );
}

function Relations({ graph, t, navigate }: { graph: WikiGraph; t: CodexLabels; navigate: CodexHomeProps['navigate'] }) {
  const sources = graph.items.filter((item) => (item.payload.links.relations ?? []).some((relation) => graph.byId.has(relation.id)));
  if (sources.length === 0) return <p className="text-sm text-fg-muted">{t.noRelations}</p>;
  return (
    <ul className="space-y-3">
      {sources.map((item) => (
        <li key={item.id} className="rounded-lg border border-line-subtle bg-surface px-4 py-3">
          <EntryLink item={item} navigate={navigate} className="font-serif font-semibold text-heading hover:text-accent" />
          <ul className="mt-2 space-y-1 text-sm">
            {(item.payload.links.relations ?? []).map((relation, index) => {
              const target = graph.byId.get(relation.id);
              if (!target) return null;
              return (
                <li key={index} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-fg-muted">{relation.label ?? t.relations[relation.kind]}</span>
                  <Icon name="arrow-right" className="text-fg-faint" />
                  <EntryLink item={target} navigate={navigate} className="text-fg-secondary hover:text-accent" />
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export default function CodexHome({ t, dictionary, graph, isDm, view, navigate, newIds, actions }: CodexHomeProps) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [visibility, setVisibility] = useState('');
  // The dashboard links here with ?new=1
  const [onlyNew, setOnlyNew] = useState(() => new URLSearchParams(window.location.search).has('new'));

  const found = useMemo(
    () =>
      searchWiki(graph, query).filter(
        (item) => (!onlyNew || newIds.has(item.id)) && (!type || item.payload.type === type) && (!status || item.payload.status === status) && (!visibility || (item.payload.audience ? 'selected' : item.visibility) === visibility),
      ),
    [graph, query, type, status, visibility, onlyNew, newIds],
  );
  const searching = query.trim().length > 0;
  const shown = searching ? 'list' : view;

  const typeOptions = [{ value: '', label: t.filters.allTypes }, ...[...WIKI_TYPES, 'custom' as const].map((value) => ({ value, label: t.types[value] }))];
  const statusOptions = [{ value: '', label: t.filters.allStatuses }, ...[...WIKI_STATUSES, 'custom' as const].map((value) => ({ value, label: t.statuses[value] }))];
  const visibilityOptions = [
    { value: '', label: t.filters.allVisibility },
    { value: 'party', label: t.visibility.party },
    { value: 'selected', label: t.visibility.selected },
    { value: 'gm', label: t.visibility.gm },
  ];

  // An empty wiki is one stage: nothing to search, filter or sort yet
  if (graph.items.length === 0) {
    return (
      <KeyEmpty
        rows={['wiki']}
        size="stage"
        art="empty-wiki"
        title={isDm ? t.emptyPage.title : t.emptyPage.playerTitle}
        action={(first) =>
          isDm && (
            <Button variant="primary" icon="plus" onClick={() => navigate({ page: 'edit', code: null })}>
              {first ? t.emptyPage.action : t.newEntry}
            </Button>
          )
        }
      >
        {isDm ? t.emptyPage.text : t.emptyPage.playerText}
      </KeyEmpty>
    );
  }

  let body;
  if (shown === 'geography') {
    const nodes = wikiTree(graph, 'locatedIn', (item) => PLACE_TYPES.has(item.payload.type));
    body = nodes.length > 0 ? <Tree nodes={nodes} t={t} graph={graph} navigate={navigate} members={false} newIds={newIds} /> : <p className="text-sm text-fg-muted">{t.noGeography}</p>;
  } else if (shown === 'organization') {
    const nodes = wikiTree(graph, 'partOf', (item) => GROUP_TYPES.has(item.payload.type) || graph.members.has(item.id));
    body = nodes.length > 0 ? <Tree nodes={nodes} t={t} graph={graph} navigate={navigate} members newIds={newIds} /> : <p className="text-sm text-fg-muted">{t.noOrganization}</p>;
  } else if (shown === 'encyclopedia') {
    const groups = ENCYCLOPEDIA_TYPES.map((kind) => ({ kind, items: graph.items.filter((item) => item.payload.type === kind) })).filter((group) => group.items.length > 0);
    body =
      groups.length > 0 ? (
        <div className="space-y-5">
          {groups.map((group) => (
            <section key={group.kind} className="space-y-2" aria-label={t.types[group.kind]}>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">{t.types[group.kind]}</h3>
              <ul className="space-y-2">
                {group.items.map((item) => (
                  <EntryRow key={item.id} item={item} t={t} navigate={navigate} newIds={newIds} actions={actions} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <p className="text-sm text-fg-muted">{t.noEncyclopedia}</p>
      );
  } else if (shown === 'relations') {
    body = <Relations graph={graph} t={t} navigate={navigate} />;
  } else {
    body = (
      <>
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField label={t.filters.type} value={type} options={typeOptions} onChange={setType} />
          <SelectField label={t.filters.status} value={status} options={statusOptions} onChange={setStatus} />
          {isDm && <SelectField label={t.filters.visibility} value={visibility} options={visibilityOptions} onChange={setVisibility} />}
        </div>
        <Toggle checked={onlyNew} onChange={setOnlyNew} label={formatMessage(t.reads.onlyNew, { count: newIds.size })} disabled={newIds.size === 0 && !onlyNew} />
        <p className="text-2xs text-fg-muted" role="status">
          {formatMessage(t.count, { count: found.length })}
        </p>
        {found.length > 0 ? (
          <ul className="space-y-2">
            {found.map((item) => (
              <EntryRow key={item.id} item={item} t={t} navigate={navigate} newIds={newIds} actions={actions} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">{t.noResults}</p>
        )}
      </>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <SearchField
          label={t.search}
          hideLabel
          value={query}
          onChange={setQuery}
          placeholder={t.searchPlaceholder}
          clearLabel={dictionary.ui.clearSearch}
          className="min-w-0 flex-1"
        />
        {isDm && (
          <Button icon="plus" onClick={() => navigate({ page: 'edit', code: null })}>
            {t.newEntry}
          </Button>
        )}
      </div>
      {!searching && (
        <Tabs
          tabs={CODEX_VIEWS.map((id) => ({ id, label: t.views[id], icon: VIEW_ICONS[id] }))}
          value={view}
          onChange={(next) => navigate({ page: 'home', view: next }, true)}
          label={t.views.label}
          compact
          idPrefix="codex-views"
        />
      )}
      {!searching && view !== 'list' && <p className="text-xs text-fg-muted">{t.viewHints[view]}</p>}
      {searching ? (
        <div className="space-y-3">{body}</div>
      ) : (
        <div {...tabPanelProps('codex-views', view, true)} className="space-y-3">
          {body}
        </div>
      )}
    </div>
  );
}
