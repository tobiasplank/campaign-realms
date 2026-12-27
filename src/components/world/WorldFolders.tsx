/**
 * The world register as folders with lines (plan
 * documentation/20261224_plan_world_tree.md, phase 2): places inside places,
 * the persons and organizations of an entry in a folder of their own. Which
 * folders are open is kept per filter while the page is open.
 */
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import Icon, { type IconName } from '../base/Icon';
import WorldPicture, { type Articles } from './WorldPicture';
import type { WorldGraph, WorldKind, WorldNode, WorldTreeNode } from '../../lib/world';
import { bundleId, foldersAtStart, foldersTo, LOOSE, sortedFolders, topFolders } from '../../lib/world/folders';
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
export function useFolders(tree: readonly WorldTreeNode[], graph: WorldGraph | null, kind: WorldKind, selected: string | null): Folders {
  const [folded, setFolded] = useState<Partial<Record<WorldKind, ReadonlySet<string>>>>({});
  const start = useMemo(() => foldersAtStart(tree, kind), [tree, kind]);
  const way = graph && selected ? foldersTo(graph, selected).join(' ') : '';
  useEffect(() => {
    if (way) setFolded((before) => ({ ...before, [kind]: new Set([...(before[kind] ?? start), ...way.split(' ')]) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only another way opens folders: what the reader closes afterwards stays closed
  }, [way, kind]);
  const open = folded[kind] ?? start;
  const toggle = (id: string) =>
    setFolded((before) => {
      const next = new Set(before[kind] ?? start);
      if (!next.delete(id)) next.add(id);
      return { ...before, [kind]: next };
    });
  return { open, toggle };
}

interface ListProps {
  articles: Articles;
  selected: string | null;
  dictionary: TranslationDictionary;
  onSelect: (id: string) => void;
}

function EntryButton({ node, below, articles, selected, dictionary, onSelect }: ListProps & { node: WorldNode; below?: string }) {
  const facts = [dictionary.codex.types[node.payload.type], below, node.visibility !== 'party' ? dictionary.world.page.gmOnly : undefined].filter(Boolean);
  return (
    <button type="button" className="realm-folder-name flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1 text-left text-fg hover:bg-surface-hover" data-entry={node.id} aria-current={selected === node.id ? 'true' : undefined} onClick={() => onSelect(node.id)}>
      <WorldPicture node={node} articles={articles} />
      <span className="min-w-0">
        <span className="realm-folder-title block truncate leading-snug">{node.payload.title}</span>
        <span className="block truncate text-2xs text-fg-muted">{facts.join(' · ')}</span>
      </span>
    </button>
  );
}

/** What a search found, each with the entry it lies in */
export function WorldResults({ results, graph, ...list }: ListProps & { results: readonly WorldNode[]; graph: WorldGraph }) {
  return (
    <ul className="realm-folders">
      {results.map((node) => (
        <li key={node.id} className="realm-folder-row flex items-center gap-2.5">
          <EntryButton {...list} node={node} below={node.payload.parentId ? graph.byId.get(node.payload.parentId)?.payload.title : undefined} />
        </li>
      ))}
    </ul>
  );
}

/** Arrow keys as in a file manager: up and down between the names, right opens, left closes or goes up */
function onArrows(event: KeyboardEvent<HTMLUListElement>) {
  const at = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('.realm-folder-name') : null;
  if (!at || event.altKey || event.ctrlKey || event.metaKey) return;
  const names = [...event.currentTarget.querySelectorAll<HTMLElement>('.realm-folder-name')];
  const fold = at.parentElement?.querySelector<HTMLElement>('.realm-folder-fold');
  const isOpen = fold?.getAttribute('aria-expanded') === 'true';
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (step) names[names.indexOf(at) + step]?.focus();
  else if (event.key === 'ArrowRight' && fold) {
    if (isOpen) names[names.indexOf(at) + 1]?.focus();
    else fold.click();
  } else if (event.key === 'ArrowLeft') {
    if (fold && isOpen) fold.click();
    else at.closest('ul')?.closest('li')?.querySelector<HTMLElement>('.realm-folder-name')?.focus();
  } else return;
  event.preventDefault();
}

export default function WorldFolders({ tree, folders, ...list }: ListProps & { tree: readonly WorldTreeNode[]; folders: Folders }) {
  const t = list.dictionary.world.page;
  const { open, toggle } = folders;

  const fold = (id: string, name: string) => (
    <button type="button" className="realm-folder-fold grid shrink-0 place-items-center rounded-full text-fg" aria-expanded={open.has(id)} aria-label={id === LOOSE ? t.looseFolder : formatMessage(t.folder, { name })} onClick={() => toggle(id)}>
      <Icon name={open.has(id) ? 'minus' : 'plus'} />
    </button>
  );
  const entry = ({ node, children }: WorldTreeNode): ReactNode => (
    <li key={node.id}>
      <div className="realm-folder-row flex items-center gap-2.5">
        {children.length > 0 ? fold(node.id, node.payload.title) : <span className="realm-folder-dot grid shrink-0 place-items-center" />}
        <EntryButton {...list} node={node} />
      </div>
      {children.length > 0 && open.has(node.id) && <ul>{inside(node.id, children)}</ul>}
    </li>
  );
  const bundle = (id: string, name: string, icon: IconName, entries: readonly WorldTreeNode[]): ReactNode =>
    entries.length > 0 && (
      <li key={id}>
        <div className="realm-folder-row flex items-center gap-2.5">
          {fold(id, name)}
          <button type="button" className="realm-folder-name flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1 text-left text-fg hover:bg-surface-hover" aria-expanded={open.has(id)} onClick={() => toggle(id)}>
            <Icon name={icon} className="mx-1" />
            <span>
              {name} <span className="ml-0.5 text-fg-muted">{entries.length}</span>
            </span>
          </button>
        </div>
        {open.has(id) && <ul>{entries.map(entry)}</ul>}
      </li>
    );
  const inside = (id: string, children: readonly WorldTreeNode[]): ReactNode => {
    const { group, person, place } = sortedFolders(children);
    return (
      <>
        {bundle(bundleId(id, 'group'), t.filterGroups, 'users', group)}
        {bundle(bundleId(id, 'person'), t.filterPersons, 'user', person)}
        {place.map(entry)}
      </>
    );
  };

  const { places, loose } = topFolders(tree);
  return (
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- arrow keys between the names, which are real buttons
    <ul className="realm-folders" onKeyDown={onArrows}>
      {places.map(entry)}
      {bundle(LOOSE, t.loose, 'folder', loose)}
    </ul>
  );
}
