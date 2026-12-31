/**
 * The world register as folders with lines (plan
 * documentation/20261224_plan_world_tree.md, phase 2; two views, views.ts):
 * places inside places with their persons in a folder of their own, or
 * organizations with their members by rank. Which folders are open is kept
 * per view and filter while the page is open.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Icon from '../base/Icon';
import EntryNotes, { entryFacts, memberFacts } from './EntryWords';
import WorldPicture, { type Articles } from './WorldPicture';
import type { WorldGraph, WorldKind, WorldNode, WorldTreeNode } from '../../lib/world';
import { bundleId, foldersAtStart, foldersTo, sortedFolders, treeRoots } from '../../lib/world/folders';
import type { WorldView } from '../../lib/world/views';
import { folderArrows } from './folderArrows';
import { formatMessage } from '../../lib/ui/format';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import '../../styles/world.css';

export interface Folders {
  open: ReadonlySet<string>;
  toggle: (id: string) => void;
}

/** Open folders, also while a search or the form stands in their place. A chosen entry opens its way */
export function useFolders(tree: readonly WorldTreeNode[], view: WorldView | null, kind: WorldKind, selected: string | null): Folders {
  const [folded, setFolded] = useState<Partial<Record<string, ReadonlySet<string>>>>({});
  const key = `${view?.kind} ${kind}`;
  const start = useMemo(() => foldersAtStart(tree, kind), [tree, kind]);
  const way = view && selected ? foldersTo(view, selected).join(' ') : '';
  useEffect(() => {
    if (way) setFolded((before) => ({ ...before, [key]: new Set([...(before[key] ?? start), ...way.split(' ')]) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only another way opens folders: what the reader closes afterwards stays closed
  }, [way, key]);
  const open = folded[key] ?? start;
  const toggle = (id: string) =>
    setFolded((before) => {
      const next = new Set(before[key] ?? start);
      if (!next.delete(id)) next.add(id);
      return { ...before, [key]: next };
    });
  return { open, toggle };
}

interface ListProps {
  graph: WorldGraph;
  articles: Articles;
  selected: string | null;
  dictionary: TranslationDictionary;
  onSelect: (id: string) => void;
}

function EntryButton({ node, facts, notes, articles, selected, onSelect }: Pick<ListProps, 'articles' | 'selected' | 'onSelect'> & { node: WorldNode; facts: string; notes?: ReactNode }) {
  const chosen = selected === node.id;
  return (
    <button type="button" className="realm-folder-name" data-entry={node.id} aria-current={chosen ? 'true' : undefined} onClick={() => onSelect(node.id)}>
      <WorldPicture node={node} articles={articles} />
      <span className="min-w-0">
        <span className={chosen ? 'realm-folder-title realm-chosen' : 'realm-folder-title'}>{node.payload.title}</span> {facts && <span className="realm-folder-type">{facts}</span>}
        {notes}
      </span>
    </button>
  );
}

/** What a search found: a place with what it lies in, everything else with where it belongs */
export function WorldResults({ results, graph, dictionary, ...list }: ListProps & { results: readonly WorldNode[] }) {
  return (
    <ul className="realm-folders">
      {results.map((node) => (
        <li key={node.id} className="realm-folder-row">
          <EntryButton
            {...list}
            node={node}
            facts={entryFacts(node, dictionary, node.ties || !node.payload.parentId ? undefined : graph.byId.get(node.payload.parentId)?.payload.title)}
            notes={<EntryNotes node={node} graph={graph} kind={null} dictionary={dictionary} />}
          />
        </li>
      ))}
    </ul>
  );
}

export default function WorldFolders({ tree, view, folders, ...list }: ListProps & { tree: readonly WorldTreeNode[]; view: WorldView; folders: Folders }) {
  const { dictionary, graph } = list;
  const t = dictionary.world.page;
  const { open, toggle } = folders;

  const fold = (id: string, name: string) => (
    <button type="button" className="realm-folder-fold" aria-expanded={open.has(id)} aria-label={formatMessage(t.folder, { name })} onClick={() => toggle(id)}>
      <Icon name={open.has(id) ? 'minus' : 'plus'} />
    </button>
  );
  const entry = ({ node, children, membership }: WorldTreeNode): ReactNode => (
    <li key={node.id}>
      <div className="realm-folder-row">
        {children.length > 0 ? fold(node.id, node.payload.title) : <span className="realm-folder-dot" />}
        <EntryButton
          {...list}
          node={node}
          facts={membership ? memberFacts(node, membership, dictionary) : entryFacts(node, dictionary)}
          notes={!membership && <EntryNotes node={node} graph={graph} kind={view.kind} dictionary={dictionary} />}
        />
      </div>
      {children.length > 0 && open.has(node.id) && <ul>{inside(node.id, children)}</ul>}
    </li>
  );
  const inside = (id: string, children: readonly WorldTreeNode[]): ReactNode => {
    const { persons, rest } = sortedFolders(children);
    // Members are what an organization is made of: they stand in it openly
    if (view.kind === 'organizational' || persons.length === 0) return children.map(entry);
    const bundle = bundleId(id);
    return (
      <>
        <li>
          <div className="realm-folder-row">
            {fold(bundle, t.filterPersons)}
            <button type="button" className="realm-folder-name" aria-expanded={open.has(bundle)} onClick={() => toggle(bundle)}>
              <Icon name="user" />
              <span>
                <span className="realm-folder-title">{t.filterPersons}</span> <span className="realm-folder-type">{persons.length}</span>
              </span>
            </button>
          </div>
          {open.has(bundle) && <ul>{persons.map(entry)}</ul>}
        </li>
        {rest.map(entry)}
      </>
    );
  };

  return (
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- arrow keys between the names, which are real buttons
    <ul className="realm-folders" onKeyDown={folderArrows}>
      {/* What stands alone is below, as beside the family tree (WorldAside) */}
      {treeRoots(tree).roots.map(entry)}
    </ul>
  );
}
