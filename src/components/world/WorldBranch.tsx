/**
 * The family tree on phones (plan
 * documentation/20261224_plan_world_tree.md, phase 3): one branch at a time.
 * On top what the entry lies in, then the entry itself, below it what lies
 * inside. Shown by `WorldTree`, which brings the styles.
 */
import { useEffect, useRef, useState } from 'react';
import Icon from '../base/Icon';
import EntryNotes, { entryFacts, memberFacts } from './EntryWords';
import WorldPicture from './WorldPicture';
import type { WorldTreeProps } from './WorldTree';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import type { WorldTreeNode } from '../../lib/world';
import type { Membership } from '../../lib/world/ties';
import { entryIn, wayTo } from '../../lib/world/views';
import { sortedFolders, treeRoots } from '../../lib/world/folders';

export default function WorldBranch({ tree, graph, view, articles, dictionary, found, last, onOpen, aside }: WorldTreeProps) {
  const t = dictionary.world.page;
  // What stands alone is below the tree
  const { roots: tops } = treeRoots(tree);
  // Where the search or the reader was: a branch itself, or the row of an entry with nothing inside
  const [start] = useState(() => {
    const id = found ?? last;
    const wanted = id ? entryIn(tree, id) : null;
    if (!id || !wanted) return { at: tops.length === 1 ? tops[0].node.id : null, row: null };
    if (wanted.children.length > 0) return { at: id, row: null };
    return { at: wayTo(view, id).at(-1)?.id ?? null, row: id };
  });
  const [at, setAt] = useState<string | null>(start.at);
  /** The branches whose persons are folded in; members of an organization are what it is made of */
  const [folded, setFolded] = useState<Partial<Record<string, boolean>>>(start.row && start.at ? { [start.at]: false } : {});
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
  const above = current ? (wayTo(view, current.node.id).at(-1) ?? null) : null;

  const card = ({ node, membership }: Pick<WorldTreeNode, 'node'> & { membership?: Membership }, onClick: () => void, chosen = false) => (
    <button type="button" className="realm-branch-row" data-entry={node.id} aria-current={chosen || node.id === start.row || undefined} onClick={onClick}>
      <WorldPicture node={node} articles={articles} large />
      <span className="min-w-0 flex-1">
        <span className={chosen || node.id === start.row ? 'realm-tree-title realm-chosen' : 'realm-tree-title'}>{node.payload.title}</span>
        <span className="realm-tree-type">{membership ? memberFacts(node, membership, dictionary) : entryFacts(node, dictionary)}</span>
        {!membership && <EntryNotes node={node} graph={graph} kind={view.kind} dictionary={dictionary} />}
      </span>
      {chosen ? <span className="realm-branch-open">{t.tree.open}</span> : <Icon name="chevron-right" className="shrink-0" />}
    </button>
  );
  // An entry with nothing inside has no branch of its own: it opens
  const item = (entry: WorldTreeNode) => <li key={entry.node.id}>{card(entry, () => (entry.children.length > 0 ? setAt(entry.node.id) : onOpen(entry.node.id)))}</li>;
  const { persons, rest } = current ? sortedFolders(current.children) : { persons: [], rest: tops };
  const many = tops.length > 1;
  const personsOpen = current !== null && !(folded[current.node.id] ?? view.kind === 'geographic');
  return (
    <div className="space-y-8">
      <div ref={list}>
        {current && (above || many) && (
          <>
            <div className="realm-surface">
              {above ? (
                card({ node: above }, () => setAt(above.id))
              ) : (
                <button type="button" className="realm-branch-row" onClick={() => setAt(null)}>
                  <Icon name="globe" />
                  <span className="realm-tree-title flex-1">{t.topLevel}</span>
                  <Icon name="chevron-right" className="shrink-0" />
                </button>
              )}
            </div>
            <span className="realm-branch-line" aria-hidden="true" />
          </>
        )}
        {current && <div className="realm-surface">{card({ node: current.node }, () => onOpen(current.node.id), true)}</div>}
        <div className="realm-branch" data-top={!current || undefined}>
          {current && persons.length > 0 && (
            <ul className="realm-surface realm-list-rule">
              <li>
                <button type="button" className="realm-branch-row" aria-expanded={personsOpen} onClick={() => setFolded((before) => ({ ...before, [current.node.id]: personsOpen }))}>
                  <Icon name="user" />
                  <span className="realm-tree-title flex-1">{view.kind === 'organizational' ? t.members : t.filterPersons}</span>
                  <span className="realm-tree-type">{persons.length}</span>
                  <Icon name={personsOpen ? 'chevron-down' : 'chevron-right'} className="shrink-0" />
                </button>
                {personsOpen && <ul className="realm-list-rule pl-4">{persons.map(item)}</ul>}
              </li>
            </ul>
          )}
          {rest.length > 0 && <ul className="realm-surface realm-list-rule">{rest.map(item)}</ul>}
        </div>
      </div>
      {aside}
    </div>
  );
}
