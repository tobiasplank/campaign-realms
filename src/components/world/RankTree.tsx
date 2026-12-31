/**
 * The members of an organization by rank (views.ts, `rankLevels`): on wide
 * screens a tree from the highest rank down, on narrow ones a row of the
 * surface for each. A rank many bear stands as one surface in the tree, so
 * no line is wider than the page.
 */
import type { ReactNode } from 'react';
import Icon from '../base/Icon';
import EntryNotes from './EntryWords';
import WorldPicture, { type Articles } from './WorldPicture';
import { useWide } from '../../lib/ui/useWide';
import type { TranslationDictionary } from '../../i18n/en';
import '../../styles/world.css';
import '../../i18n/parts/world';
import type { WorldGraph, WorldTreeNode } from '../../lib/world';
import type { RankLevel } from '../../lib/world/views';

/** So many of one rank stand beside each other, each below a line */
const BESIDE = 4;

interface RankTreeProps {
  levels: readonly RankLevel[];
  graph: WorldGraph;
  articles: Articles;
  dictionary: TranslationDictionary;
  onSelect: (id: string) => void;
}

export default function RankTree({ levels, graph, articles, dictionary, onSelect }: RankTreeProps) {
  const t = dictionary.world.page;
  const wide = useWide();
  const name = ({ rank }: RankLevel) => rank ?? t.noRank;
  /** What the rank beside or above it does not say */
  const words = ({ node, membership }: WorldTreeNode, rank: string | null): ReactNode => {
    const facts = [rank, node.character ? t.character : null, membership?.secret || node.visibility !== 'party' ? t.gmOnlyShort : null].filter(Boolean).join(', ');
    return (
      <>
        {facts && <span className="realm-picture-rows__detail">{facts}</span>}
        <EntryNotes node={node} graph={graph} kind="organizational" dictionary={dictionary} />
      </>
    );
  };
  const member = (entry: WorldTreeNode, rank: string | null, sign = false) => (
    <button type="button" className="realm-rank-member" onClick={() => onSelect(entry.node.id)}>
      <WorldPicture node={entry.node} articles={articles} large />
      <span className="min-w-0 flex-1">
        <span className="realm-picture-rows__name">{entry.node.payload.title}</span>
        {words(entry, rank)}
      </span>
      {sign && <Icon name="chevron-right" className="realm-world-tiles__sign" />}
    </button>
  );

  if (!wide || levels.length === 1)
    return (
      <div className="realm-ranks">
        {levels.map((level) => (
          <section key={name(level)} aria-label={name(level)}>
            {(levels.length > 1 || level.rank) && <h3>{name(level)}</h3>}
            <ul className="realm-world-tiles">
              {level.members.map((entry) => (
                <li key={entry.node.id}>{member(entry, null, true)}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  return (
    <ol className="realm-rank-tree">
      {levels.map((level) => (
        <li key={name(level)} aria-label={name(level)}>
          {level.members.length <= BESIDE ? (
            <ul className="realm-rank-tree__beside">
              {level.members.map((entry) => (
                <li key={entry.node.id}>{member(entry, name(level))}</li>
              ))}
            </ul>
          ) : (
            <div className="realm-rank-tree__many realm-surface">
              <h3>
                {name(level)} <span>{level.members.length}</span>
              </h3>
              <ul>
                {level.members.map((entry) => (
                  <li key={entry.node.id}>{member(entry, null)}</li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
