/**
 * The entries of the wiki in the view the reader chose: a list with search and
 * filter, the encyclopedia by type, geography and organization as folders, and
 * who regards whom how. Stands beside the open entry (CodexApp.tsx).
 */
import { useState, type ReactNode } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import SelectField from '../base/SelectField';
import CodexTree from './CodexTree';
import { EntryLine, EntryLink, entryLink, ItemPicture, type EntryListProps } from './EntryLink';
import { useEntryMenu, type EntryActions } from './EntryMenu';
import { CODEX_VIEWS, relationTone, type CodexLabels, type CodexView } from './shared';
import { formatMessage } from '../../lib/ui/format';
import { ENCYCLOPEDIA_TYPES, GROUP_TYPES, PLACE_TYPES } from '../../lib/wiki/entry';
import { wikiTree, type WikiItem } from '../../lib/wiki/graph';
import '../../styles/campaign.css';
import '../../styles/world.css';
import '../../styles/writing.css';

/** Rows shown before "Show all": a campaign may hold hundreds */
const SHOWN = 40;

interface CodexHomeProps extends EntryListProps {
  /** Entries with something new for the reader */
  newIds: ReadonlySet<string>;
  /** Three-dot menu of the rows */
  actions?: EntryActions;
  /** What stands beside the list */
  current: WikiItem | undefined;
  /** What search and filter leave */
  found: readonly WikiItem[];
  /** Search words are typed: the list shows, whatever the view is */
  searching: boolean;
  /** What the search finds without the filter, with the way there */
  others: ReactNode;
  /** Opens the filter; not in views it does not narrow */
  filter: { count: number; open: () => void } | null;
  onView: (view: CodexView) => void;
  onReset: () => void;
}

type RowsProps = EntryListProps & Pick<CodexHomeProps, 'newIds' | 'actions' | 'current'>;

function Row({ item, newIds, actions, current, ...list }: RowsProps & { item: WikiItem }) {
  const { t, navigate } = list;
  const { menu, bar } = useEntryMenu(item, t, navigate, actions);
  return (
    <>
      <PictureRow
        id={item.id}
        picture={<ItemPicture item={item} />}
        name={item.payload.title}
        detail={
          <>
            <EntryLine item={item} {...list} />
            {item.payload.summary && <span className="realm-codex-summary">{item.payload.summary}</span>}
          </>
        }
        current={item === current}
        {...entryLink(item, list)}
        end={
          <span className="flex shrink-0 items-center">
            {newIds.has(item.id) ? <span className="text-2xs font-semibold text-gold">{t.reads.new}</span> : !menu && <Icon name="chevron-right" className="text-fg-secondary" />}
            {menu}
          </span>
        }
      />
      {bar && <li>{bar}</li>}
    </>
  );
}

function Rows({ items, ...props }: RowsProps & { items: readonly WikiItem[] }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="realm-surface realm-list-rule realm-picture-rows">
        {(all ? items : items.slice(0, SHOWN)).map((item) => (
          <Row key={item.id} item={item} {...props} />
        ))}
      </ul>
      {!all && items.length > SHOWN && (
        <div className="mt-2 flex justify-center">
          <Button variant="ghost" onClick={() => setAll(true)}>
            {formatMessage(props.t.list.showAll, { count: items.length })}
          </Button>
        </div>
      )}
    </>
  );
}

/** Opens the filter and says how many of its questions narrow the list */
export function FilterButton({ t, count, open }: { t: CodexLabels; count: number; open: () => void }) {
  return (
    <Button variant="ghost" icon="filter" data-codex-filter onClick={open}>
      {count > 0 ? formatMessage(t.filters.openCount, { count }) : t.filters.open}
    </Button>
  );
}

/** Who, how, whom: a row for each relation */
function Relations(list: EntryListProps) {
  const { graph, t } = list;
  const rows = graph.items.flatMap((from) =>
    (from.payload.links.relations ?? []).flatMap((relation, index) => {
      const to = graph.byId.get(relation.id);
      return to ? [{ key: `${from.id}:${index}`, from, to, relation }] : [];
    }),
  );
  if (rows.length === 0) return <p className="text-fg-secondary">{t.noRelations}</p>;
  return (
    <ul className="realm-surface realm-list-rule realm-picture-rows">
      {rows.map(({ key, from, to, relation }) => (
        <li key={key}>
          <ItemPicture item={from} />
          <span className="realm-codex-relation">
            <EntryLink item={from} list={list} />
            <b data-tone={relationTone(relation.kind)}>{relation.label ?? t.relations[relation.kind]}</b>
            <EntryLink item={to} list={list} />
          </span>
          <ItemPicture item={to} />
        </li>
      ))}
    </ul>
  );
}

export default function CodexHome({ found, searching, others, filter, onView, onReset, ...props }: CodexHomeProps) {
  const { t, lang, graph, view, navigate, newIds, current } = props;
  const list: EntryListProps = { t, lang, graph, view, navigate };
  const nothing = (text: string) => <p className="text-fg-secondary">{text}</p>;
  let body: ReactNode;
  if (searching || view === 'list')
    body =
      found.length > 0 ? (
        <>
          <Rows items={found} {...props} />
          {others && <div className="mt-4">{others}</div>}
        </>
      ) : (
        others || (
          <div className="space-y-1">
            <p className="realm-codex-none">{t.noResults}</p>
            {(filter?.count ?? 0) > 0 && (
              <Button variant="ghost" className="-ml-2" onClick={onReset}>
                {t.filters.reset}
              </Button>
            )}
          </div>
        )
      );
  else if (view === 'relations') body = <Relations {...list} />;
  else if (view === 'encyclopedia') {
    const groups = ENCYCLOPEDIA_TYPES.map((kind) => ({ kind, items: graph.items.filter((item) => item.payload.type === kind) })).filter((group) => group.items.length > 0);
    body = groups.length > 0 ? (
      <div className="space-y-6">
        {groups.map(({ kind, items }) => (
          <section key={kind}>
            <h2 className="realm-section-title">
              {t.types[kind]} <span>{items.length}</span>
            </h2>
            <Rows items={items} {...props} />
          </section>
        ))}
      </div>
    ) : (
      nothing(t.noEncyclopedia)
    );
  } else {
    const along = view === 'geography' ? 'locatedIn' : 'partOf';
    const nodes = wikiTree(graph, along, (item) => (along === 'locatedIn' ? PLACE_TYPES.has(item.payload.type) : GROUP_TYPES.has(item.payload.type) || graph.members.has(item.id)));
    body = nodes.length > 0 ? <CodexTree key={view} nodes={nodes} along={along} current={current} newIds={newIds} {...list} /> : nothing(along === 'locatedIn' ? t.noGeography : t.noOrganization);
  }

  return (
    <>
      <div className="flex items-end gap-3">
        <SelectField label={t.views.label} value={searching ? 'list' : view} options={CODEX_VIEWS.map((id) => ({ value: id, label: t.views[id] }))} onChange={onView} className="min-w-0 flex-1" />
        {filter && (
          <div className="shrink-0 lg:hidden">
            <FilterButton t={t} {...filter} />
          </div>
        )}
      </div>
      <div className="realm-split__scroll">
        {body}
        {!searching && (view === 'geography' || view === 'organization') && <p className="mt-4 text-2xs text-fg-secondary">{t.onlyWiki}</p>}
      </div>
    </>
  );
}
