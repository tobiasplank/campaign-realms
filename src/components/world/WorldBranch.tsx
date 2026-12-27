/**
 * The family tree on phones (plan
 * documentation/20261224_plan_world_tree.md, phase 3): one branch at a time.
 * On top what the entry lies in, then the entry itself, below it what lies
 * inside. Shown by `WorldTree`, which brings the styles.
 */
import { useEffect, useRef, useState } from 'react';
import Icon, { type IconName } from '../base/Icon';
import WorldPicture from './WorldPicture';
import type { WorldTreeProps } from './WorldTree';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import { worldIcon, type WorldNode, type WorldTreeNode } from '../../lib/world';
import { bundleId, foldersTo, LOOSE, sortedFolders, topFolders } from '../../lib/world/folders';

function entryIn(tree: readonly WorldTreeNode[], id: string): WorldTreeNode | null {
  for (const entry of tree) {
    const hit = entry.node.id === id ? entry : entryIn(entry.children, id);
    if (hit) return hit;
  }
  return null;
}

export default function WorldBranch({ tree, graph, articles, dictionary, found, last, onOpen }: WorldTreeProps) {
  const t = dictionary.world.page;
  const { places, loose } = topFolders(tree);
  // Where the search or the reader was: a branch itself, or the row of an entry with nothing inside
  const [start] = useState(() => {
    const id = found ?? last;
    const wanted = id ? entryIn(tree, id) : null;
    if (!id || !wanted) return { at: places.length === 1 && loose.length === 0 ? places[0].node.id : null, row: null };
    if (wanted.children.length > 0) return { at: id, row: null };
    const parent = wanted.node.payload.parentId;
    return { at: parent && graph.byId.has(parent) ? parent : null, row: id };
  });
  const [at, setAt] = useState<string | null>(start.at);
  const [openBundles, setOpenBundles] = useState<ReadonlySet<string>>(() => new Set(start.row ? foldersTo(graph, start.row) : []));
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!start.row) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-entry="${start.row}"]`);
    // `preventScroll`: the row goes to the middle, not to the edge under the bar
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'center' });
  }, [start]);
  // The card someone tapped is gone, the one of its branch stands on top
  const before = useRef(start.at);
  useEffect(() => {
    if (before.current === at) return;
    before.current = at;
    list.current?.querySelector<HTMLElement>(at ? `[data-entry="${at}"]` : 'button')?.focus();
  }, [at]);
  const current = at ? entryIn(tree, at) : null;
  const above = current?.node.payload.parentId ? (graph.byId.get(current.node.payload.parentId) ?? null) : null;

  const card = (node: WorldNode, onClick: () => void, chevron: boolean, chosen = false) => (
    <button type="button" className="realm-branch-card" data-entry={node.id} aria-current={chosen || node.id === start.row || undefined} onClick={onClick}>
      <WorldPicture node={node} articles={articles} large />
      <span className="min-w-0 flex-1">
        <span className="realm-tree-title">{node.payload.title}</span>
        <span className="realm-tree-type">
          <Icon name={worldIcon(node.payload.type)} />
          <span>{dictionary.codex.types[node.payload.type]}</span>
          {node.visibility !== 'party' && <Icon name="eye-off" aria-label={t.gmOnly} />}
        </span>
      </span>
      {chevron && <Icon name="chevron-right" className="shrink-0 text-fg-muted" />}
    </button>
  );
  // An entry with nothing inside has no branch of its own: it opens
  const item = ({ node, children }: WorldTreeNode) => <li key={node.id}>{card(node, () => (children.length > 0 ? setAt(node.id) : onOpen(node.id)), true)}</li>;
  const bundle = (id: string, name: string, icon: IconName, entries: readonly WorldTreeNode[]) => {
    if (entries.length === 0) return null;
    const isOpen = openBundles.has(id);
    return (
      <li key={id}>
        <button
          type="button"
          className="realm-branch-card realm-branch-bundle"
          aria-expanded={isOpen}
          onClick={() =>
            setOpenBundles((before) => {
              const next = new Set(before);
              if (!next.delete(id)) next.add(id);
              return next;
            })
          }
        >
          <Icon name={icon} />
          <span className="realm-tree-title flex-1">{name}</span>
          <span className="text-fg-muted">{entries.length}</span>
          <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} className="shrink-0 text-fg-muted" />
        </button>
        {isOpen && <ul className="realm-branch">{entries.map(item)}</ul>}
      </li>
    );
  };

  const { group, person, place } = current ? sortedFolders(current.children) : { group: [], person: [], place: places };
  const many = places.length + loose.length > 1;
  return (
    <div ref={list}>
      {current && above && card(above, () => setAt(above.id), true)}
      {current && !above && many && (
        <button type="button" className="realm-branch-card realm-branch-bundle" onClick={() => setAt(null)}>
          <Icon name="globe" />
          <span className="realm-tree-title flex-1">{t.topLevel}</span>
          <Icon name="chevron-right" className="shrink-0 text-fg-muted" />
        </button>
      )}
      {current && (above || many) && <span className="realm-branch-line" aria-hidden="true" />}
      {current && card(current.node, () => onOpen(current.node.id), false, true)}
      <ul className="realm-branch" data-top={!current || undefined}>
        {current && bundle(bundleId(current.node.id, 'group'), t.filterGroups, 'users', group)}
        {current && bundle(bundleId(current.node.id, 'person'), t.filterPersons, 'user', person)}
        {place.map(item)}
        {!current && bundle(LOOSE, t.loose, 'folder', loose)}
      </ul>
    </div>
  );
}
